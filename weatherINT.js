export const $ = (id) => document.getElementById(id);

import { fmtTemp, fmtWind, fmtWindText, fmtDistance, fmtPrecip } from './units.js';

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

const tempBox = $('tempBox'); 
const flagBG = $('flagBG');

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
}

const WEATHER_TTL = 10 * 60 * 1000;
const LONG_TTL = 30 * 24 * 60 * 60 * 1000;
const keyFor = (prefix, lat, lon) => `${prefix}:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
const LS_CURRENT_LOCATION = 'formation:current-location';
const pendingForecasts = new Map();

const round = (v) => (v == null ? null : Math.round(v));

const COMPASS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const compassFor = (deg) => (deg == null ? null : COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]);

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

/* ---------- Open Meteo ---------- */

const WMO = {
    0: 'Clear', 1: 'Mostly Clear', 2: 'Partly Cloudy', 3: 'Cloudy',
    45: 'Fog', 48: 'Fog',
    51: 'Light Drizzle', 53: 'Drizzle', 55: 'Heavy Drizzle',
    56: 'Freezing Drizzle', 57: 'Freezing Drizzle',
    61: 'Light Rain', 63: 'Rain', 65: 'Heavy Rain',
    66: 'Freezing Rain', 67: 'Freezing Rain',
    71: 'Light Snow', 73: 'Snow', 75: 'Heavy Snow', 77: 'Snow Grains',
    80: 'Rain Showers', 81: 'Rain Showers', 82: 'Heavy Rain Showers',
    85: 'Snow Showers', 86: 'Heavy Snow Showers',
    95: 'Thunderstorms', 96: 'Thunderstorms with Hail', 99: 'Thunderstorms with Hail'
}

function describe(code, isDay) {
    let text = WMO[code] ?? 'Cloudy'

    if (isDay && /clear/i.test(text)) text = text.replace('Clear', 'Sunny')
    return text
}

async function fetchOpenMeteo(lat, lon) {
    const url = new URL('https://api.open-meteo.com/v1/forecast')
    url.search = new URLSearchParams({
        latitude: lat,
        longitude: lon,
        hourly: 'temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,weather_code,is_day,' +
                'precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        temperature_unit: 'fahrenheit',
        wind_speed_unit: 'mph',
        precipitation_unit: 'mm',
        timezone: 'auto',
        timeformat: 'unixtime',
        forecast_days: 8,
        forecast_hours: 36,
    })
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Open-Meteo error: ${res.status}`)
    const d = await res.json()

    const hourly = d.hourly.time.map((t, i) => {
        const isDay = d.hourly.is_day[i] === 1
        return {
            startTime: new Date(t * 1000).toISOString(),
            endTime: new Date((t + 3600) * 1000).toISOString(),
            temperature: Math.round(d.hourly.temperature_2m[i]),
            shortForecast: describe(d.hourly.weather_code[i], isDay),
            isDaytime: isDay,
            precipChance: d.hourly.precipitation_probability[i],
            precipAmount: d.hourly.precipitation[i],
            feelsLike: round(d.hourly.apparent_temperature[i]),
            humidity: round(d.hourly.relative_humidity_2m[i]),
            dewPoint: round(d.hourly.dew_point_2m[i]),
            windSpeed: round(d.hourly.wind_speed_10m[i]),
            windDirection: compassFor(d.hourly.wind_direction_10m[i]),
            windGusts: round(d.hourly.wind_gusts_10m[i]),
            visibility: d.hourly.visibility?.[i] == null ? null : d.hourly.visibility[i] / 1609.344   // meters -> miles
        }
    })

    const daily = []
    d.daily.time.forEach((t, i) => {
        const name = i === 0 ? 'Today'
            : new Date(t * 1000).toLocaleDateString('en-US', { weekday: 'long', timeZone: d.timezone })
        const high = Math.round(d.daily.temperature_2m_max[i])
        const low = Math.round(d.daily.temperature_2m_min[i])
        const short = describe(d.daily.weather_code[i], true)
        const pop = d.daily.precipitation_probability_max[i]

        daily.push({
            name, startTime: new Date(t * 1000).toISOString(),
            temperature: high, shortForecast: short, pop, isDaytime: true
        })
        daily.push({
            name: `${name} Night`, startTime: new Date((t + 43200) * 1000).toISOString(),
            temperature: low, shortForecast: short, pop, isDaytime: false
        })
    })
    return { hourly, daily }
}

async function cachedForecast(part, lat, lon) {
    const key = keyFor('om2', lat, lon);
    const cached = cache.get(key);
    if (cached && cached.age < WEATHER_TTL) return cached.value[part];

    let request = pendingForecasts.get(key);
    if (!request) {
        request = fetchOpenMeteo(lat, lon).then(data => {
            cache.set(key, data)
            return data
        });
        pendingForecasts.set(key, request);
        request.then(
            () => pendingForecasts.delete(key),
            () => pendingForecasts.delete(key)
        );
    }

    if (cached) {
        request.catch(err => console.warn('Forecast refresh failed; showing cached data:', err));
        return cached.value[part];
    }

    return (await request)[part];
}

export const getHourly = (lat, lon) => cachedForecast('hourly', lat, lon);
export const getDaily  = (lat, lon) => cachedForecast('daily', lat, lon);

export async function getPlace(lat, lon) {
    const key = keyFor('place', lat, lon)
    const cached = cache.get(key)
    if (cached && cached.age < LONG_TTL) return cached.value
    
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
    const res = await fetch(url)
    if (!res.ok) return 'Current Location'
    const j = await res.json()
    const place = [j.city || j.locality, j.principalSubdivisionCode?.split('-')[1] || j.principalSubdivision]
        .filter(Boolean).join(', ') || 'Current Location'
    cache.set(key, place)
    return place
}

export function upcoming(periods) {
    const i = periods.findIndex(p => new Date(p.endTime) > Date.now());
    return periods.slice(Math.max(i, 0));
}

export async function getCurrentWeather(lat, lon) {
    const [periods, place] = await Promise.all([getHourly(lat, lon), getPlace(lat, lon)]);
    return { ...upcoming(periods)[0], place };
}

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
        temperature.textContent = fmtTemp(period.temperature)

        const hour = document.createElement('time');
        hour.dateTime = period.startTime;
        hour.textContent = new Date(period.startTime).toLocaleTimeString([], { hour: 'numeric' });


        item.append(hour, icon, temperature);
        return item;
    }));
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
        if (c === lowCompound) marks.push(`Low ${fmtTemp(low)}`)
        if (c === highCompound) marks.push(`High ${fmtTemp(high)}`)
        const tag = document.createElement('em');
        tag.textContent = marks.join('\n');

        item.append(tyre, name, tag);
        return item;
    }));
    box.hidden = false
    titlerow.replaceChildren(lowTitle, title, highTitle)
    box.replaceChildren(titlerow, row);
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
    text.textContent =
    `${today.shortForecast}. High temperature of ${fmtTemp(today.high) ?? '--'}, ` +
    `low of ${fmtTemp(today.low) ?? '--'}.` +
    (today.pop != null ? ` Chance of precipitation ${today.pop}%.` : '');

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
    console.log(locationName)
    console.log(shortendName)

    const days = groupDailyPeriods(daily);
    $('location').textContent = shortendName;
    $('currentTemp').textContent = fmtTemp(now.temperature) ?? '--°'
    $('conditions').textContent = now.shortForecast;
    paintFlag(flagBG, tempBox, flagFor(now.shortForecast));
    renderHourlyForecast(periods.slice(0, 12));
    render7DayForecast(days);
    renderDayCompound(days);
    renderEngineerBox(days)
    renderCompoundDialog(days)
    renderExtraDetails(now)

    document.querySelector('#header .activeAlert')?.remove();
}
export function renderCompoundDialog(days) {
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
    title.textContent = "Today's Compounds";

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

    box.hidden = false
    titlerow.replaceChildren(lowTitle, title, highTitle)
    box.replaceChildren(header, titlerow, row, TextBox);
}

export function renderExtraDetails(now) {

    console.log(now.startTime, now.precipAmount);
    
    const box = $('extraDetails');
    if (!box) return;

    const wind = fmtWind(now.windSpeed)

    const titles = [
        ['Feels like ', './icons/thermometer.svg', fmtTemp(now.feelsLike)],
    ['Humidity ', './icons/droplets.svg', now.humidity != null ? `${now.humidity}%` : null],
    ['Wind ', './icons/wind.svg',
        wind ? `${wind} ${now.windDirection ?? ''}`.trim() : null,
        now.windGusts != null ? `Gusts: ${fmtWind(now.windGusts)}` : null],
    ['Dew point ', './icons/thermometer-droplets.svg', fmtTemp(now.dewPoint)],
    ['Precipitation ', './icons/droplet.svg', 
        now.precipChance != null ? `${now.precipChance}%` : null,
        now.precipAmount != null ? fmtPrecip(now.precipAmount) : null],
    ['Visibility ', './icons/eye.svg', fmtDistance(now.visibility)]
];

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