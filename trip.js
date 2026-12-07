import { domestic, international, getProvider, resolveLocation, hourlyFor } from './providers.js';
const { $ } = domestic

const dilog = $('tripDialog')
const form = $('tripForm')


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
                lon: r.longitude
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
            ul.replaceChildren(); }
        li.append(btn)
        ul.append(li)
    }
}

export async function createTrip(data) {
    console.log(data)
    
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

    console.log(weather)
    
    const tripFile = { ...data, weather }
    const jsonString = JSON.stringify(tripFile, null, 2)

    const blob = new Blob([jsonString], { type: "application/json" })

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.title}-formationTripFile.json`
    a.click();

    URL.revokeObjectURL(url)
}

form.addEventListener('submit', (e) => {
    e.preventDefault()

    const data = Object.fromEntries(new FormData(form))

    const trip = {
        title: data.title.trim(),
        date: data.date,
        location: data.location,
        latitude: Number(data.latitude),
        longitude: Number(data.longitude)
    }

    createTrip(trip)
})