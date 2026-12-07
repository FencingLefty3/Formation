export const $ = (id) => document.getElementById(id);

import { fmtTemp, fmtWind, fmtWindText, fmtDistance, fmtPrecip } from './units.js';

const tempBox = $('tempBox');
const flagBG = $('flagBG');
const dialog = $('alertDialog');

export const FLAG_COLORS = {
    green: '#1dd284', yellow: '#d2cc1d', red: '#d22c1d',
    blue: '#3b5f8f', white: '#f5f5f7', black: '#222'
};
export const BANDS = [
    { id: 1, label: 'C1', max: 15,       description: 'C1 is the heaviest compound. Heavy winter coat, hat and gloves is recommended.' },
    { id: 2, label: 'C2', max: 32,       description: 'C2 is a heavy compound. An insulated jacket or a light coat is recommended.' },
    { id: 3, label: 'C3', max: 44,       description: 'C3 is a versatile compound. A heavy to medium sweatshirt is recommended.' },
    { id: 4, label: 'C4', max: 69,       description: 'C4 is a high-performance compound. A light sweatshirt or a t-shirt is recommended.' },
    { id: 5, label: 'C5', max: Infinity, description: 'C5 is the softest compound. A light t-shirt and shorts is recommended.' }
];
export const COMPOUNDS = [
    { id: 'hard', ring: 'var(--white)', label: 'Hard', letter: 'H', max: 1 },
    { id: 'med', ring: 'var(--yellow)', label: 'Medium', letter: 'M', max: 2 },
    { id: 'soft', ring: 'var(--red)', label: 'Soft', letter: 'S', max: 3 }
]

export const cToF = (c) => (c == null ? null : Math.round(c * 9 / 5 + 32));

const GRID_LAYERS = {
    apparent: { key: 'apparentTemperature', convert: cToF },
    visibility: { key: 'visibility', convert: (m) => m / 1609.34 },
    gusts: { key: 'windGust', convert: (kmh) => kmh * 0.621371 },
    precipitation: { key: 'quantitativePrecipitation', convert: mm => mm }
}


const BY_MAX = [...BANDS].sort((a, b) => a.max - b.max); 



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
    if (cached && cached.age < LONG_TTL && cached.value.gridUrl) return cached.value;

    const res = await fetch(`https://api.weather.gov/points/${lat},${lon}`, { headers: NWS_HEADERS });
    if (!res.ok) throw new Error(`Points API error: ${res.status}`);
    const props = (await res.json()).properties;
    const rel = props.relativeLocation?.properties;

    const info = {
        hourlyUrl: props.forecastHourly,
        dailyUrl: props.forecast,
        gridUrl: props.forecastGridData,
        place: rel ? [rel.city, rel.state, rel.country].filter(Boolean).join(', ') : 'Current Location'
    };
    cache.set(key, info);
    return info;
}

async function cachedForecast(prefix, urlKey, lat, lon, pick = (json) => json.properties.periods) {
    const key = keyFor(prefix, lat, lon);
    const cached = cache.get(key);
    if (cached && cached.age < WEATHER_TTL) return cached.value;

    let request = pendingForecasts.get(key);
    if (!request) {
        request = (async () => {
            const info = await getGridInfo(lat, lon);
            const res = await fetch(info[urlKey], { headers: NWS_HEADERS });
            if (!res.ok) throw new Error(`Forecast API error: ${res.status}`);
            const periods = pick(await res.json());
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

function parseInterval(interval) {
    const [startStr, durStr] = interval.split('/');
    const start = new Date(startStr).getTime()
    const hours = Number(durStr.match(/(\d+)H/)?.[1] || 0);
    const days = Number(durStr.match(/(\d+)D/)?.[1] || 0);
    const end = start + ((days * 24 + hours) * 60 * 60 * 1000);
    return { start, end };
}

const compactLayer = (layer, convert) =>
    (layer?.values ?? [])
        .filter(({ value }) => value != null)
        .map(({ validTime, value }) => ({ ...parseInterval(validTime), value: convert(value) }));

export const getGridLayers = (lat, lon) =>
    cachedForecast('layers', 'gridUrl', lat, lon, (json) =>
        Object.fromEntries(
            Object.entries(GRID_LAYERS).map(([name, { key, convert }]) =>
                [name, compactLayer(json.properties[key], convert)])
        )
    );

export const valuesAt = (layer, when) => {
    const t = new Date(when).getTime();
    return layer?.find(v => t >= v.start && t < v.end)?.value ?? null;     // was .temp
};

const rangeIn = (layer, start, end) => {
    const a = new Date(start).getTime();
    const b = new Date(end).getTime();
    const vals = (layer ?? []).filter(v => v.end > a && v.start < b).map(v => v.value);   // was v.temp
    return vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : null;
};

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
        temperatures.textContent = `H ${fmtTemp(day.high) ?? '--'} / L ${fmtTemp(day.low) ?? '--'}`

        const condition = document.createElement('span');
        condition.className = 'dailyCondition';
        condition.textContent = day.shortForecast;

        item.append(date, icon, condition, temperatures);
        return item;
    }));
}

export function groupDailyPeriods(periods, apparent = []) {
    const days = [];

    for (const period of periods) {
        const feels = rangeIn(apparent, period.startTime, period.endTime);

        if (period.isDaytime) {
            days.push({
                name: period.name,
                date: period.startTime,
                
                feelsLike: feels?.max ?? null,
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
                feelsLike: feels?.min ?? null,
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
        temperature.textContent = fmtTemp(period.temperature)

        const hour = document.createElement('time');
        hour.dateTime = period.startTime;
        hour.textContent = new Date(period.startTime).toLocaleTimeString([], { hour: 'numeric' });


        item.append(hour, icon, temperature);
        return item;
    }));
}
export function renderDayCompound(days, soon) {
    const box = $('compoundBox');
    const today = days[0]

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
        if (c === lowCompound) marks.push(`Low ${fmtTemp(low)}`)
        if (c === highCompound) marks.push(`High ${fmtTemp(high)}`)
        if (c.label === recommended?.band?.label) marks.push(`Recommended`);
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
    h2.textContent = 'Kit Strategy';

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
        if (c === lowCompound) marks.push(`Low ${fmtTemp(low)}`)
        if (c === highCompound) marks.push(`High ${fmtTemp(high)}`);
        if (c.label === recommended?.band?.label) marks.push(`Recommended`);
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
        if (c.label === recommended?.band?.label) {
            var SIZE = true
        }

        const div = document.createElement('div');
        div.className = 'compoundText';
        div.classList.toggle('active', active);

        const span = document.createElement('span');
        span.className = 'compoundSpan';
        span.style.setProperty('--ring', COMPOUND ? COMPOUND.ring : 'rgba(255, 255, 255, 0.35)');
        span.style.setProperty('--size', SIZE ? '70%' : '20%');

        const text = document.createElement('p');
        text.textContent = c.description;


        div.append(span, text);
        return div;
    }));

    
    const recommendedBox = document.createElement('div');
    recommendedBox.className = 'recommendedBox';

    const reccommandedText = document.createElement('p');
    reccommandedText.textContent = 'The recommended compound is based on the average temperature for the next 4 hours and the current temperature. It is designed to suggest an outfit that provides optimal performance and comfort throughout the day.';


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

export function renderExtraDetails(now, feelsLike, { visibility, gust, precipAmount } = {}) {
    const box = $('extraDetails');

    console.log(now.startTime, precipAmount);

   if (!box) return;

   const wind = fmtWindText( now.windSpeed)

   const titles = [
        ['Feels like ', './icons/thermometer.svg', fmtTemp(feelsLike)],
        ['Humidity ', './icons/droplets.svg', now.relativeHumidity?.value != null ? `${Math.round(now.relativeHumidity.value)}%` : null],
        ['Wind ', './icons/wind.svg', 
            wind ? `${wind} ${now.windDirection ?? ''}`.trim() : null, 
            gust != null ? `Gusts: ${fmtWind(gust)}` : null],
        ['Dew point ', './icons/thermometer-droplets.svg', fmtTemp(cToF(now.dewpoint?.value))],
        ['Precipitation ', './icons/droplet.svg', 
            now.probabilityOfPrecipitation?.value != null ? `${now.probabilityOfPrecipitation.value}%` : null,
            precipAmount != null ? fmtPrecip(precipAmount) : null],
        ['Visibility ', './icons/eye.svg', fmtDistance(visibility)]
   ]

   box.replaceChildren(...titles.map(([label, iconSrc, value, value2]) => {
       const group = document.createElement('div')
       group.className = 'detailTitle'

       const title = document.createElement('div')
       title.className = 'detailTitleLabel'

       const icon = document.createElement('img')
       icon.src = iconSrc
       icon.alt = label

       const name = document.createElement('small')
       name.textContent = label

       title.append(icon, name)

       const what = document.createElement('strong')
       what.textContent = value ?? '--'

       const what2 = document.createElement('small')

        if (value2) {
            what2.textContent = value2 ?? '--'
        } else {
            what2.remove()
        }

       group.append(title, what, what2 ? what2 : null)
       return group;
   }));
   box.hidden = false
}

export async function renderWeather(location) {
    const [hourly, daily, layers] = await Promise.all([
        getHourly(location.lat, location.lon),
        getDaily(location.lat, location.lon),
        getGridLayers(location.lat, location.lon).catch(() => ({}))
    ]);

    const periods = upcoming(hourly);
    const now = periods[0];
    if (!now) throw new Error('No current hourly forecast is available.');

    const feelsLike = valuesAt(layers.apparent, now.startTime) ?? now.temperature;
    const visibility = valuesAt(layers.visibility, now.startTime);
    const gust = valuesAt(layers.gusts, now.startTime);
    const precipAmount = valuesAt(layers.precipitation, now.startTime)

    const locationName = location.name
    const shortendName = locationName.split(', ')[0]
    const soon = Math.min(...periods.slice(0, 4).map(p => p.temperature));
    console.log(locationName)
    console.log(shortendName)

    const days = groupDailyPeriods(daily, layers.apparent);
    console.log('Days:', days);
    $('location').textContent = shortendName;
    $('currentTemp').textContent = fmtTemp(now.temperature) ?? '--°'
    $('conditions').textContent = now.shortForecast;
    paintFlag(flagBG, tempBox, flagFor(now.shortForecast));
    renderHourlyForecast(periods.slice(0, 12));
    render7DayForecast(days);
    renderDayCompound(days, soon);
    renderCompoundDialog(days, soon)
    renderEngineerBox(days)
    renderExtraDetails(now, feelsLike, { visibility, gust, precipAmount })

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
