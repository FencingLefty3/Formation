import { domestic, getProvider, hourlyFor } from './providers.js';
import { fmtTemp } from './units.js';
const { $ } = domestic

const dilog = $('tripDialog')
const form = $('tripForm')
const shareButton = $('shareTripFile')
let selectedPlace = null
let pendingTripFile = null


export async function searchPlaces(q) {
    try {
        const params = new URLSearchParams({
            name: q, count: 8, language: 'en', format: 'json'
        })
        const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`)
        if (!res.ok) throw new Error(`Geocoding error: ${res.status}`)
        const data = await res.json()

        return (data.results ?? [])
            .map(r => ({
                id: `${r.latitude.toFixed(2)},${r.longitude.toFixed(2)}`,
                name: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
                lat: r.latitude,
                lon: r.longitude,
                timezone: r.timezone
            }))
    } catch (err) {
        console.error('Place search failed:', err)
        return []
    }
}


export function renderResults(places) {
    const ul = $('results')
    ul.innerHTML = ''
    for (const place of places) {
        const li = document.createElement('li')
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = place.name
        btn.onclick = () => { 
            $('searchInput').value = place.name;
            $('tripLat').value = place.lat;
            $('tripLon').value = place.lon;
            selectedPlace = place;
            ul.replaceChildren();
        }
        li.append(btn)
        ul.append(li)
    }
}

export function loadTrip(trip) {
    if (!trip || !Array.isArray(trip.weather)) {
        throw new Error('The selected file is not a valid trip forecast.');
    }

    const location = { lat: Number(trip.latitude), lon: Number(trip.longitude) };
    if (!Number.isFinite(location.lat) || !Number.isFinite(location.lon)) {
        throw new Error('The trip file does not contain valid coordinates.');
    }

    const provider = getProvider(location)
    const periods = provider.upcoming(trip.weather);
    const now = periods[0];
    const days = provider.groupDailyPeriods(periods);
    if (!now) throw new Error('The trip file has no hourly forecast periods.');

    $('location').textContent = `${trip.date} • ${trip.location}` || trip.location || trip.title || 'Trip forecast'
    $('currentTemp').textContent = fmtTemp(now.temperature) ?? '--°'
    $('conditions').textContent = now.shortForecast ?? '';
    provider.paintFlag($('flagBG'), $('tempBox'), provider.flagFor(now.shortForecast ?? ''));
    provider.renderHourlyForecast(periods.slice(0, 12));
    provider.renderDayCompound(days)
    provider.renderCompoundDialog(days)

    for (const id of ['forcastBox', 'activeAlert', 'engineerBox', 'extraDetails']) {
        const box = $(id);
        box.replaceChildren();
        box.hidden = true;
    }

    dilog.close();
}

export async function createTrip(data) {
    if (!data.timezone) throw new Error('Select a location from the search results first.');

    const location = { lat: data.latitude, lon: data.longitude };
    const periods = await hourlyFor(location)
    
    const dateAtDestination = new Intl.DateTimeFormat('en-CA', {
        timeZone: data.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });

    const weather = periods.filter(period =>
        dateAtDestination.format(new Date(period.startTime)) === data.date
    )
    if (!weather.length) {
        throw new Error('No hourly forecast is available for the selected trip date.');
    }

    const tripFile = { ...data, weather }
    const jsonString = JSON.stringify(tripFile, null, 2)

    const file = new File([jsonString], `${data.title}-formationTripFile.json`, {
        type: 'application/json'
    })

    if (navigator.share && navigator.canShare?.({ files: [file] })) {
        pendingTripFile = file
        shareButton.hidden = false
        return
    }

    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name
    a.click();

    URL.revokeObjectURL(url)
}

form.addEventListener('submit', async (e) => {
    e.preventDefault()

    const data = Object.fromEntries(new FormData(form))
    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    const place = selectedPlace
        && selectedPlace.lat === latitude
        && selectedPlace.lon === longitude
        ? selectedPlace
        : null;

    const trip = {
        title: data.title.trim(),
        date: data.date,
        location: data.city,
        latitude,
        longitude,
        timezone: place?.timezone
    }

    try {
        pendingTripFile = null
        shareButton.hidden = true
        await createTrip(trip)
    } catch (error) {
        console.error('Could not create trip forecast:', error);
        alert(error.message);
    }
})

shareButton.addEventListener('click', async () => {
    if (!pendingTripFile || !navigator.share) return

    try {
        await navigator.share({
            files: [pendingTripFile],
            title: pendingTripFile.name
        })
    } catch (error) {
        if (error.name !== 'AbortError') {
            console.error('Could not share trip forecast:', error);
            alert(error.message);
        }
    }
})

$('searchInput').addEventListener('input', () => {
    selectedPlace = null;
    $('tripLat').value = '';
    $('tripLon').value = '';
})

$('jsonFileInput').addEventListener('change', async (e) => {
    const file = e.currentTarget.files[0];
    if (!file) return;

    try {
        const trip = JSON.parse(await file.text());
        loadTrip(trip)
    } catch (error) {
        console.error('Could not load trip forecast:', error);
        alert(error.message || 'The selected file is not valid trip JSON.');
    }
})