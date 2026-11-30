import {
    $, paintFlag, flagFor, iconFor, upcoming, COMPOUNDS, compoundFor, openAlert, severityDetails, urgencyDetails, addAlertDetail,
    getHourly, getDaily, getActiveAlerts, formatAlertDate, alertFor, renderWeather, render7DayForecast, renderEngineerBox, 
    renderDayCompound, renderHourlyForecast, groupDailyPeriods, resolveLocation, getCachedLocation, getSelectedId, BANDS
} from './weatherUS.js';
/*import {
    $, paintFlag, flagFor, upcoming, COMPOUNDS, compoundFor,
    getHourly, getDaily, getActiveAlerts, resolveLocation, getCachedLocation, getSelectedId,
    BANDS
} from './weatherINT.js';*/

const tempBox = $('tempBox');
const flagBG = $('flagBG');
const dialog = $('alertDialog');

//--------------------------------------- UPDATE ---------------------------------------------//

async function updateUS() {
    const selectedId = getSelectedId();
    const cachedLocation = getCachedLocation(selectedId);
    let renderedFromCache = false;

    if (cachedLocation) {
        try {
            await renderWeather(cachedLocation);
            renderedFromCache = true;
        } catch (err) {
            console.warn('Could not load cached weather:', err);
        }
    }

    try {
        const location = await resolveLocation(selectedId);
        if (!cachedLocation || !sameLocation(cachedLocation, location) || !renderedFromCache) {
            await renderWeather(location);
        }
    } catch (err) {
        console.error('Failed to fetch NWS weather data:', err);
        if (!renderedFromCache) $('noLocation').showModal();
    }
}

async function updateINT() {
    const selectedId = getSelectedId();
    const cachedLocation = getCachedLocation(selectedId);
    let renderedFromCache = false;

    if (cachedLocation) {
        try {
            await renderWeather(cachedLocation);
            renderedFromCache = true;
        } catch (err) {
            console.warn('Could not load cached weather:', err);
        }
    }

    try {
        const location = await resolveLocation(selectedId);
        if (!cachedLocation || !sameLocation(cachedLocation, location) || !renderedFromCache) {
            await renderWeather(location);
        }
    } catch (err) {
        console.error('Failed to fetch NWS weather data:', err);
        if (!renderedFromCache) $('noLocation').showModal();
    }
}

function sameLocation(first, second) {
    return Number(first.lat).toFixed(2) === Number(second.lat).toFixed(2)
        && Number(first.lon).toFixed(2) === Number(second.lon).toFixed(2);
}


//--------------------------------------- NAV ---------------------------------------------//




dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    dialog.close();
  }
});
$('map').addEventListener('click', () => {
    location.href = 'map.html'
});
updateUS();
setInterval(updateUS, 10 * 60 * 1000);n