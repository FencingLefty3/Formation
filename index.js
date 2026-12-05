import { domestic, international, getProvider, resolveLocation } from './providers.js';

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

async function render(location) {
    const provider = getProvider(location)
    try {
        await provider.renderWeather(location)
    } catch (err) {
        if (provider !== domestic ) throw err;
        await international.renderWeather(location)
    }
    
}

const runUpdate = update

//--------------------------------------- NAV ---------------------------------------------//

$('unitsBox').addEventListener('click', () => {
    $('unitsDialog').showModal()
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