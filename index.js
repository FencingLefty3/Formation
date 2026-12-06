import { domestic, international, getProvider, resolveLocation } from './providers.js';

import { searchPlaces, renderResults } from './trip.js'
import { getUnits, setUnits } from './units.js'

const { $ } = domestic

const tempBox = $('tempBox');
const flagBG = $('flagBG');
const dialog = $('alertDialog');

//--------------------------------------- UPDATE ---------------------------------------------//


async function update() {
    const selectedId = domestic.getSelectedId();
    const cachedLocation = domestic.getCachedLocation(selectedId);
    let renderedFromCache = false;

    if (cachedLocation) {
        try {
            await render(cachedLocation);
            renderedFromCache = true;
        } catch (err) {
            console.warn('Could not load cached weather:', err);
        }
    }

    try {
        const location = await resolveLocation(selectedId);
        if (!cachedLocation || !sameLocation(cachedLocation, location) || !renderedFromCache) {
            await render(location);
        }
    } catch (err) {
        console.error('Failed to fetch weather data:', err);
        if (!renderedFromCache) $('noLocation').showModal();
    }
}

function sameLocation(first, second) {
    return Number(first.lat).toFixed(2) === Number(second.lat).toFixed(2)
        && Number(first.lon).toFixed(2) === Number(second.lon).toFixed(2);
}

let shown = null        

async function render(location) {
    shown = location
    const provider = getProvider(location)
    try {
        await provider.renderWeather(location)
    } catch (err) {
        if (provider !== domestic) throw err
        await international.renderWeather(location)
    }
}

// in initUnitsDialog:
const changed = () => { if (shown) render(shown) }

const runUpdate = update

//--------------------------------------- NAV ---------------------------------------------//

function initUnitsDialog() {
    const dialog = $('unitsDialog');
    if (!dialog) return;

    const units = getUnits();
    const changed = () => update();                      // re-render from cache: instant, no refetch

    // temperature radios
    const saved = dialog.querySelector(`input[name="temperature"][value="${units.temp}"]`);
    if (saved) saved.checked = true;
    dialog.querySelectorAll('input[name="temperature"]').forEach(radio =>
        radio.addEventListener('change', () => {
            if (radio.checked) { setUnits({ temp: radio.value }); changed(); }
        }));

    // selects: element id -> setting
    for (const [id, key] of [['Wind', 'wind'], ['Precipitation', 'precip'], ['Distance', 'dist']]) {
        const el = $(id);
        if (!el) continue;
        el.value = units[key];
        el.addEventListener('change', () => { setUnits({ [key]: el.value }); changed(); });
    }

    // close on backdrop click, like your other dialogs
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

initUnitsDialog()

addEventListener('pageshow', (e) => { if (e.persisted) update(); });
addEventListener('storage', (e) => { if (e.key === 'formation:units') update(); });

$('unitsBox').addEventListener('click', () => {
    $('unitsDialog').showModal()
})

$('tripBox').addEventListener('click', () => { $('tripDialog').showModal() })
$('load-trip').addEventListener('click', () => { const today = new Date();
  const maxDate = new Date(new Date().setDate(today.getDate() + 7));     $('tripForm').hidden = false; $('tripDate').min = today.toLocaleDateString('en-CA'); $('tripDate').max = maxDate.toLocaleDateString('en-CA'); })
let searchTimer, searchSeq = 0
$('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimer)
    const q = e.target.value.trim()
    if (q.length < 2) return renderResults([])

    const seq = ++searchSeq
    searchTimer = setTimeout(async () => {
        const places = await searchPlaces(q)
        if (seq === searchSeq) renderResults(places)
    }, 250)
})

$('compoundBox').addEventListener('click', () => {
    $('compoundDialog').showModal();
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    dialog.close();
  }
});
$('map').addEventListener('click', () => {
    location.href = 'map.html'
});
runUpdate();
setInterval(runUpdate, 10 * 60 * 1000);