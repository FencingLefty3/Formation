export const $ = (id) => document.getElementById(id);

const tempBox = $('tempBox');
const flagBG = $('flagBG');
const dialog = $('alertDialog');

export const FLAG_COLORS = {
    green: '#1dd284', yellow: '#d2cc1d', red: '#d22c1d',
    blue: '#3b5f8f', white: '#f5f5f7', black: '#222'
};
export const BANDS = [
    { id: 1, label: 'C1', max: 15, description: 'C1 is the heaviest compound, designed for warmth and insulation in extreme conditions. (A heavy winter coat)' },
    { id: 2, label: 'C2', max: 32, description: 'C2 is a heavy compound, offering a balance between weight and insulation. (A insulated jacket/light coat)' },
    { id: 3, label: 'C3', max: 44, description: 'C3 is a versatile compound, providing excellent insulation in intermediate temperatures. (A heavy to medium sweatshirt)' },
    { id: 4, label: 'C4', max: 69, description: 'C4 is a high-performance compound, optimized for comfort in warm temperatures. (A light sweatshirt to t-shirt)' },
    { id: 5, label: 'C5', max: Infinity, description: 'C5 is the softest compound, designed for maximum comfort in hot conditions. (A light t-shirt and shorts)' }
]

export const COMPOUNDS = [
    { id: 'hard', ring: 'var(--white)', label: 'Hard', letter: 'H', max: 1 },
    { id: 'med', ring: 'var(--yellow)', label: 'Medium', letter: 'M', max: 2 },
    { id: 'soft', ring: 'var(--red)', label: 'Soft', letter: 'S', max: 3 }
]

const BY_MAX = [...BANDS].sort((a, b) => a.max - b.max);   // c1, c2, c3...

export const compoundFor = (temp) =>
    temp == null ? null : BY_MAX.find(c => temp <= c.max);

const cache = {
    get(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            const { t, v } = JSON.parse(raw);
            return { value: v, age: Date.now() - t };
        } catch { return null; }
    },
    set(key, value) {
        try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v: value })); }
        catch { }
    }
};

const WEATHER_TTL = 10 * 60 * 1000;
const LONG_TTL = 30 * 24 * 60 * 60 * 1000;
const NWS_HEADERS = { Accept: 'application/geo+json' };
const keyFor = (prefix, lat, lon) => `${prefix}:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
const LS_CURRENT_LOCATION = 'formation:current-location';
const pendingForecasts = new Map();

/* ---------- geolocation ---------- */
export function getLocation() {
    return new Promise((resolve, reject) => {
        if (!('geolocation' in navigator)) return reject(new Error('Geolocation not supported'));
        navigator.geolocation.getCurrentPosition(resolve, reject, {
            maximumAge: 10 * 60 * 1000,
            timeout: 10000
        });
    });
}

/* ---------- NWS ---------- */
async function getGridInfo(lat, lon) {
    const key = keyFor('grid', lat, lon);
    const cached = cache.get(key);
    if (cached && cached.age < LONG_TTL) return cached.value;

    const res = await fetch(`https://api.weather.gov/points/${lat},${lon}`, { headers: NWS_HEADERS });
    if (!res.ok) throw new Error(`Points API error: ${res.status}`);
    const props = (await res.json()).properties;
    const rel = props.relativeLocation?.properties;

    const info = {
        hourlyUrl: props.forecastHourly,
        dailyUrl: props.forecast,
        place: rel ? [rel.city, rel.state, rel.country].filter(Boolean).join(', ') : 'Current Location'
    };
    cache.set(key, info);
    return info;
}

async function cachedForecast(prefix, urlKey, lat, lon) {
    const key = keyFor(prefix, lat, lon);
    const cached = cache.get(key);
    if (cached && cached.age < WEATHER_TTL) return cached.value;

    let request = pendingForecasts.get(key);
    if (!request) {
        request = (async () => {
            const info = await getGridInfo(lat, lon);
            const res = await fetch(info[urlKey], { headers: NWS_HEADERS });
            if (!res.ok) throw new Error(`Forecast API error: ${res.status}`);
            const periods = (await res.json()).properties.periods;
            cache.set(key, periods);
            return periods;
        })();
        pendingForecasts.set(key, request);
        request.then(
            () => pendingForecasts.delete(key),
            () => pendingForecasts.delete(key)
        );
    }

    if (cached) {
        request.catch(err => console.warn('Forecast refresh failed; showing cached data:', err));
        return cached.value;
    }

    return request;
}

export const getHourly = (lat, lon) => cachedForecast('hourly', 'hourlyUrl', lat, lon);
export const getDaily = (lat, lon) => cachedForecast('daily', 'dailyUrl', lat, lon);
export const getPlace = async (lat, lon) => (await getGridInfo(lat, lon)).place;

// cached data can be older than an hour, so start from the period we're actually in
export function upcoming(periods) {
    const i = periods.findIndex(p => new Date(p.endTime) > Date.now());
    return periods.slice(Math.max(i, 0));
}

export async function getCurrentWeather(lat, lon) {
    const [periods, place] = await Promise.all([getHourly(lat, lon), getPlace(lat, lon)]);
    return { ...upcoming(periods)[0], place };
}

export async function getActiveAlerts(lat, lon) {
    const url = new URL('https://api.weather.gov/alerts/active');
    url.searchParams.set('point', `${lat},${lon}`);

    const response = await fetch(url, { headers: NWS_HEADERS });
    if (!response.ok) throw new Error(`Alerts API error: ${response.status}`);

    const { features } = await response.json();
    return features.map(({ properties }) => ({
        event: properties.event,
        headline: properties.headline,
        severity: properties.severity,
        urgency: properties.urgency,
        senderName: properties.senderName,
        area: properties.areaDesc,
        effective: properties.effective || properties.onset,
        expires: properties.expires || properties.ends,
        description: properties.description,
        instruction: properties.instruction
    }));
}

/* ---------- flags ---------- */
export function flagFor(shortForecast) {
    const t = shortForecast.toLowerCase();
    if (/thunder|tornado|hurricane|blizzard|ice storm/.test(t)) return 'red';
    if (/heavy|freezing|sleet|snow|storm/.test(t)) return 'doubleYellow';
    if (/rain|showers|drizzle|fog|haze|wind|mist/.test(t)) return 'yellow';
    return 'green';
}


// layer = the .flagLayer element, box = the element whose text color should adapt
export function paintFlag(layer, box, name) {
    layer.getAnimations({ subtree: true }).forEach(a => a.cancel());
    layer.innerHTML = '';
    layer.style.background = '';
    box.classList.toggle('darkText', name === 'yellow' || name === 'doubleYellow');

    if (name !== 'doubleYellow') {
        layer.style.background = FLAG_COLORS[name];
        return;
    }

    layer.innerHTML = '<i></i><i></i>';
    const [left, right] = layer.children;
    const timing = { duration: 1000, iterations: Infinity };

    const anims = [
        left.animate([
            { opacity: 1, easing: 'step-end' },
            { opacity: 0, offset: 0.5, easing: 'step-end' },
            { opacity: 1 }
        ], timing),
        right.animate([
            { opacity: 0, easing: 'step-end' },
            { opacity: 1, offset: 0.5, easing: 'step-end' },
            { opacity: 0 }
        ], timing)
    ];
    anims.forEach(a => { a.startTime = 0; });   // sync every double-yellow flag on the page
}

/* ---------- saved locations ---------- */
const LS_SAVED = 'formation:locations';
const LS_SELECTED = 'formation:selected';

export function getSaved() {
    try { return JSON.parse(localStorage.getItem(LS_SAVED)) ?? []; }
    catch { return []; }
}
export function setSaved(list) {
    try { localStorage.setItem(LS_SAVED, JSON.stringify(list)); } catch { }
}
export function getSelectedId() {
    try { return localStorage.getItem(LS_SELECTED) || 'current'; }
    catch { return 'current'; }
}
export function setSelectedId(id) {
    try { localStorage.setItem(LS_SELECTED, id); } catch { }
}

export function getCachedLocation(id) {
    if (id !== 'current') {
        return getSaved().find(loc => loc.id === id) || null;
    }
    try {
        const location = JSON.parse(localStorage.getItem(LS_CURRENT_LOCATION));
        if (Number.isFinite(location?.lat) && Number.isFinite(location?.lon)) return location;
    } catch { }
    return null;
}

// id is 'current' (GPS) or a saved location's id -> { lat, lon, name }
export async function resolveLocation(id) {
    if (id !== 'current') {
        const loc = getSaved().find(l => l.id === id);
        if (loc) return { lat: loc.lat, lon: loc.lon, name: loc.name };
        // the selected place was deleted: fall through to GPS
    }
    const { coords } = await getLocation();
    const { latitude: lat, longitude: lon } = coords;
    const location = { lat, lon, name: await getPlace(lat, lon) };
    try { localStorage.setItem(LS_CURRENT_LOCATION, JSON.stringify(location)); } catch { }
    return location;
}

export function render7DayForecast(days) {
    const forecastBox = $('forcastBox');

    forecastBox.replaceChildren(...days.map(day => {
        const item = document.createElement('div');
        item.className = 'dailyPeriod';

        const date = document.createElement('time');
        date.dateTime = day.date;
        date.textContent = day.name;

        const icon = document.createElement('img');
        icon.className = 'dailyIcon';
        icon.src = iconFor(day);
        icon.alt = day.shortForecast;

        const temperatures = document.createElement('strong');
        temperatures.className = 'dailyTemperatures';
        temperatures.textContent =
            `H ${day.high ?? '--'}° / L ${day.low ?? '--'}°`;

        const condition = document.createElement('span');
        condition.className = 'dailyCondition';
        condition.textContent = day.shortForecast;

        item.append(date, icon, condition, temperatures);
        return item;
    }));
}

export function groupDailyPeriods(periods) {
    const days = [];

    for (const period of periods) {
        if (period.isDaytime) {
            days.push({
                name: period.name,
                date: period.startTime,
                high: period.temperature,
                low: null,
                shortForecast: period.shortForecast,
                detailedForecast: period.detailedForecast,
                isDaytime: true
            });
        } else if (days.length) {
            days[days.length - 1].low = period.temperature;
        } else {
            
            days.push({
                name: period.name,
                date: period.startTime,
                high: null,
                low: period.temperature,
                shortForecast: period.shortForecast,
                detailedForecast: period.detailedForecast,
                isDaytime: false
            });
        }
    }

    return days.slice(0, 7);
}

export function iconFor(period) {
    const condition = period.shortForecast.toLowerCase();
    const isDaytime = period.isDaytime;
    let filename;

    if (/tornado|hurricane|blizzard|severe|warning/.test(condition)) {
        filename = 'cloud-exclamation-point.svg';
    } else if (/thunder|lightning/.test(condition)) {
        filename = 'cloud-lightning.svg';
    } else if (/snow|flurries/.test(condition)) {
        filename = 'snowflake.svg';
    } else if (/rain|shower|drizzle|sleet|freezing|ice|wind/.test(condition)) {
        filename = 'cloud-rain-wind.svg';
    } else if (/fog|mist|haze/.test(condition)) {
        filename = 'cloud-fog.svg';
    } else if (/partly|mostly sunny/.test(condition)) {
        filename = isDaytime ? 'cloud-sun.svg' : 'cloud-moon.svg';
    } else if (/cloudy|overcast/.test(condition)) {
        filename = 'cloud.svg';
    } else if (/sunny|clear|fair/.test(condition)) {
        filename = isDaytime ? 'sun.svg' : 'moon-star.svg';
    } else {
        filename = isDaytime ? 'cloud-sun.svg' : 'cloud-moon.svg';
    }

    return `icons/${filename}`;
}

export function renderHourlyForecast(periods) {
    const hourlyBox = $('hourlyBox');
    hourlyBox.replaceChildren(...periods.map(period => {
        const item = document.createElement('div');
        item.className = 'hourlyPeriod';

        const icon = document.createElement('img');
        icon.className = 'hourlyIcon';
        icon.src = iconFor(period);
        icon.alt = period.shortForecast;

        const temperature = document.createElement('strong');
        temperature.textContent = `${period.temperature}°`;

        const hour = document.createElement('time');
        hour.dateTime = period.startTime;
        hour.textContent = new Date(period.startTime).toLocaleTimeString([], { hour: 'numeric' });


        item.append(hour, icon, temperature);
        return item;
    }));
}
export function renderDayCompound(days) {
    const box = $('compoundBox');
    const today = days[0]

    const high = today?.high ?? today?.low ?? null
    const low = today?.low  ?? today?.high ?? null

    const avrg = (high + low) / 2
    const avrgCompound = compoundFor(avrg);
    const lowCompound = compoundFor(low);
    const highCompound = compoundFor(high);
    
    const Compound = avrgCompound || lowCompound || highCompound

    const titlerow = document.createElement('div');
    titlerow.className = 'compoundRow';
    titlerow.style.alignItems = 'center'
    const row = document.createElement('div');
    row.className = 'compoundRow';

    const lowTitle = document.createElement('small');
    lowTitle.className = 'compoundTitle';
    lowTitle.textContent = "Lightest";
    lowTitle.style.opacity = '0.6'

    const title = document.createElement('h3');
    title.className = 'compoundTitle';
    title.textContent = "Today's compounds";

    const highTitle = document.createElement('small');
    highTitle.className = 'compoundTitle';
    highTitle.textContent = "Heaviest";
    highTitle.style.opacity = '0.6'

    row.append(...[...BANDS].reverse().map(c => {
        
        if (Compound.id == c.id) {
            var COMPOUND = COMPOUNDS[1]
            var active = true
        } else if (Compound.id == c.id - 1) {
            var COMPOUND = COMPOUNDS[2]
            var active = true
        } else if (Compound.id == c.id + 1) {
            var COMPOUND = COMPOUNDS[0]
            var active = true
        } else {
            var active = false
        }

        const item = document.createElement('div');
        item.className = 'compound';
        item.classList.toggle('active', active);
        item.style.setProperty('--ring', COMPOUND ? COMPOUND.ring : 'rgba(255, 255, 255, 0.35)');

        const tyre = document.createElement('span');
        tyre.className = 'tyre';
        tyre.textContent = c.label;

        const name = document.createElement('small');
        name.textContent = COMPOUND ? COMPOUND.label : '';

        const marks = [];
        if (c === lowCompound) marks.push(`Low ${low}°`);
        if (c === highCompound) marks.push(`High ${high}°`);
        const tag = document.createElement('em');
        tag.textContent = marks.join('\n');

        item.append(tyre, name, tag);
        return item;
    }));
    box.hidden = false
    titlerow.replaceChildren(lowTitle, title, highTitle)
    box.replaceChildren(titlerow, row);
}
function recommendedCompound(days, nowTemp) {
    const today = days[0];
    const high = today?.high ?? today?.low;
    const low  = today?.low  ?? today?.high;
    if (high == null || low == null || nowTemp == null) return null;

    const center = compoundFor((high + low) / 2);   
    const nowBand = compoundFor(nowTemp);         

    const id = Math.min(Math.max(nowBand.id, center.id - 1), center.id + 1);

    return {
        band: BANDS.find(b => b.id === id),         
        compound: COMPOUNDS[id - center.id + 1]     
    };
}
export function renderCompoundDialog(days, soon) {
    const box = $('compoundDialog');
    const today = days[0]

    const h2 = document.createElement('h2')
    h2.textContent = 'Tyre Compounds';

    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = 'X'
    close.className = 'alertdialogClose'
    close.addEventListener('click', () => $('compoundDialog').close())

    const header = document.createElement('div');
    header.className = 'alertdialogHeader';
    header.append(h2, close);

    const high = today?.high ?? today?.low ?? null
    const low = today?.low  ?? today?.high ?? null

    const avrg = (high + low) / 2
    const avrgCompound = compoundFor(avrg);
    const lowCompound = compoundFor(low);
    const highCompound = compoundFor(high);
    const recommended = recommendedCompound(days, soon)
    
    const Compound = avrgCompound || lowCompound || highCompound

    const titlerow = document.createElement('div');
    titlerow.className = 'compoundRow';
    titlerow.style.alignItems = 'center'
    const row = document.createElement('div');
    row.className = 'compoundRow';

    const lowTitle = document.createElement('small');
    lowTitle.className = 'compoundTitle';
    lowTitle.textContent = "Lightest";
    lowTitle.style.opacity = '0.6'

    const title = document.createElement('h3');
    title.className = 'compoundTitle';
    title.textContent = "Today's compounds";

    const highTitle = document.createElement('small');
    highTitle.className = 'compoundTitle';
    highTitle.textContent = "Heaviest";
    highTitle.style.opacity = '0.6'

    row.append(...[...BANDS].reverse().map(c => {
        
        if (Compound.id == c.id) {
            var COMPOUND = COMPOUNDS[1]
            var active = true
        } else if (Compound.id == c.id - 1) {
            var COMPOUND = COMPOUNDS[2]
            var active = true
        } else if (Compound.id == c.id + 1) {
            var COMPOUND = COMPOUNDS[0]
            var active = true
        } else {
            var active = false
        }

        const item = document.createElement('div');
        item.className = 'compound';
        item.classList.toggle('active', active);
        item.style.setProperty('--ring', COMPOUND ? COMPOUND.ring : 'rgba(255, 255, 255, 0.35)');

        const tyre = document.createElement('span');
        tyre.className = 'tyre';
        tyre.textContent = c.label;

        const name = document.createElement('small');
        name.textContent = COMPOUND ? COMPOUND.label : '';

        const marks = [];
        if (c === lowCompound) marks.push(`Low ${low}°`);
        if (c === highCompound) marks.push(`High ${high}°`);
        if (c.label === recommended.band.label) marks.push(`Recommended`);
        const tag = document.createElement('em');
        tag.textContent = marks.join('\n');

        item.append(tyre, name, tag);
        return item;
    }));

    const TextBox = document.createElement('div');
    TextBox.className = 'compoundTextBox';

    TextBox.append(...[...BANDS].reverse().map(c => {
        
        if (Compound.id == c.id) {
            var COMPOUND = COMPOUNDS[1]
            var active = true
        } else if (Compound.id == c.id - 1) {
            var COMPOUND = COMPOUNDS[2]
            var active = true
        } else if (Compound.id == c.id + 1) {
            var COMPOUND = COMPOUNDS[0]
            var active = true
        } else {
            var active = false
        }

        const div = document.createElement('div');
        div.className = 'compoundText';
        div.classList.toggle('active', active);

        const span = document.createElement('span');
        span.className = 'compoundSpan';
        span.style.setProperty('--ring', COMPOUND ? COMPOUND.ring : 'rgba(255, 255, 255, 0.35)');

        const text = document.createElement('p');
        text.textContent = c.description;


        div.append(span, text);
        return div;
    }));

    
    const recommendedBox = document.createElement('div');
    recommendedBox.className = 'recommendedBox';

    const reccommandedText = document.createElement('p');
    reccommandedText.textContent = 'The recommended compound is based on the average temperature for the next 4 hours and the current temperature. It is designed to provide optimal performance and comfort throughout the day.';


    recommendedBox.append(reccommandedText);

    box.hidden = false
    titlerow.replaceChildren(lowTitle, title, highTitle)
    box.replaceChildren(header, titlerow, row, TextBox, recommendedBox);
}
export function formatAlertDate(value) {
    return value ? new Date(value).toLocaleString() : '';
}
export function alertFor(alerts) {
    const main = $('header');

    main.querySelectorAll('#activeAlert, .activeAlert')
        .forEach(alert => alert.remove());

    if (alerts === null || alerts.length === 0) return;

    const existing = $('activeAlert');
    if (existing) existing.remove();

    if (alerts === null || alerts.length === 0) return;

    const div = document.createElement('div')
    div.id = 'activeAlert';
    div.className = 'alertRow activeAlert';

    div.addEventListener('click', () => openAlert(alerts))

    const img = document.createElement('img')
    img.src = 'formationLogoWhite.png'

    const ri = document.createElement('ri')
    
    const p1 = document.createElement('p')
    const first = alerts[0].event
    const message = alerts.length > 1
        ? `${first} +${alerts.length - 1} more`
        : first;

    const words = message.trim().split(/\s+/);
    const midpoint = Math.ceil(words.length / 2);

    p1.textContent = words.length > 1
        ? `${words.slice(0, midpoint).join(' ')}\n${words.slice(midpoint).join(' ')}`
        : message;
    p1.style.whiteSpace = 'pre-line';

    const arrow = document.createElement('span');
    arrow.className = 'alertArrow'
    arrow.setAttribute('aria-hidden', 'true');


    ri.append(p1, arrow);
    div.append(img, ri);
    main.append(div);

}

export function renderEngineerBox(days) {
    const box = $('engineerBox');
    const today = days[0]
    const detailedForecast = today.detailedForecast
    const title = document.createElement('h3');
    title.className = 'compoundTitle';
    title.textContent = "Weather Engineer";

    const text = document.createElement('span');
    text.className = 'dailyCondition';
    text.textContent = detailedForecast;

    box.replaceChildren(title, text)
    box.hidden = false
}

export async function renderWeather(location) {
    const [hourly, daily] = await Promise.all([
        getHourly(location.lat, location.lon),
        getDaily(location.lat, location.lon)
    ]);

    const periods = upcoming(hourly);
    const now = periods[0];
    if (!now) throw new Error('No current hourly forecast is available.');

    const locationName = location.name
    const shortendName = locationName.split(', ')[0]
    const soon = Math.min(...periods.slice(0, 4).map(p => p.temperature));
    console.log(locationName)
    console.log(shortendName)

    const days = groupDailyPeriods(daily);
    $('location').textContent = shortendName;
    $('currentTemp').textContent = `${now.temperature}°`;
    $('conditions').textContent = now.shortForecast;
    paintFlag(flagBG, tempBox, flagFor(now.shortForecast));
    renderHourlyForecast(periods.slice(0, 12));
    render7DayForecast(days);
    renderDayCompound(days);
    renderCompoundDialog(days, soon)
    renderEngineerBox(days)

    getActiveAlerts(location.lat, location.lon)
        .then(alertFor)
        .catch(err => {
            console.error('Failed to fetch active alerts:', err);
            alertFor(null);
        });
}

export function openAlert(alerts) {
    const title = document.createElement('h2')
    title.textContent = 'Weather Alerts';

    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = 'X'
    close.className = 'alertdialogClose'
    close.addEventListener('click', () => dialog.close())

    const header = document.createElement('div');
    header.className = 'alertdialogHeader';
    header.append(title, close);

    const cards = alerts.map(alert => {
        const card = document.createElement('article')
        card.className = 'alertDetails'
        const heading = document.createElement('strong')
        heading.textContent = alert.event || 'Weather Alert'
        card.append(heading);

        addAlertDetail(card, 'Headline', alert.headline)
        const severity = alert.severity || 'Unknown';

        const severityRow = document.createElement('p');
        const severityLabel = document.createElement('strong');
        severityLabel.textContent = `Severity: `;
        const severityContent = document.createElement('span');
        severityContent.textContent = `${severity.toLowerCase()}`

        const severityDescription = document.createElement('span');
        severityDescription.textContent = severityDetails(severity);

        severityRow.append(
            severityLabel,
            severityContent,
            document.createElement('br'),
            severityDescription
        );
        card.append(severityRow);
        addAlertDetail(card, 'Urgency', urgencyDetails(alert.urgency))
        addAlertDetail(card, 'Affected area', alert.area)
        addAlertDetail(card, 'Effective', formatAlertDate(alert.effective))
        addAlertDetail(card, 'Expires', formatAlertDate(alert.expires))
        addAlertDetail(card, 'Description', alert.description, 'alertDescription')
        addAlertDetail(card, 'Instructions', alert.instruction, 'alertDescription')
        addAlertDetail(card, 'Issued by', alert.senderName)
        return card;
    });

    dialog.replaceChildren(header, ...cards)
    dialog.showModal()
}

export function severityDetails(severity) {
    const descriptions = {
        Extreme: 'Extraordinary threat to life or property',
        Severe: 'Significant threat to life or property',
        Moderate: 'Possible threat to life or property',
        Minor: 'Minimal or no known threat to life or property',
        Unknown: 'Threat level is unknown'
    };
    return descriptions[severity] || '';
}

export function urgencyDetails(urgency) {
    const descriptions = {
        Immediate: 'Responsive action should be taken immediately',
        Expected: 'Responsive action should be taken soon (within the next hour)',
        Future: 'Responsive action should be taken in the near future',
        Past: 'Responsive action is no longer required',
        Unknown: 'Urgency is unknown'
    };
    return descriptions[urgency] || '';
}

export function addAlertDetail(card, label, value, className = '', bool) {
    if (!value) return;

    const row = document.createElement('p');
    if (className) row.className = className
    const name = document.createElement('strong');
    name.textContent = `${label}: `;
    const br = document.createElement('br')
    if (bool === false) row.append(name, document.createTextNode(String(value)));
    else row.append(name, br, document.createTextNode(String(value)));
    card.append(row);
}
