import * as domestic from './weatherUS.js';
import * as international from './weatherINT.js';

export { domestic, international };

export function isUS(lat, lon) {
    const inBox = (a, b, c, d) => lat >= a && lat <= b && lon >= c && lon <= d;
    return inBox(24, 49.5, -125, -66.5)    // lower 48
        || inBox(51, 71.5, -170, -129)     // Alaska
        || inBox(18.5, 22.5, -161, -154);  // Hawaii
}

export const getProvider = (loc) => loc && isUS(loc.lat, loc.lon) ? domestic : international;

export async function placeFor(lat, lon) {
    if (isUS(lat, lon)) {
        try { return await domestic.getPlace(lat, lon); } catch { }
    }
    return international.getPlace(lat, lon);
}

export async function resolveLocation(id) {
    if (id !== 'current') {
        const saved = domestic.getSaved().find(l => l.id === id);
        if (saved) return { lat: saved.lat, lon: saved.lon, name: saved.name };
    }
    const { coords } = await domestic.getLocation();
    const { latitude: lat, longitude: lon } = coords;
    const location = { lat, lon, name: await placeFor(lat, lon) };
    try { localStorage.setItem('formation:current-location', JSON.stringify(location)); } catch { }
    return location;
}

// hourly periods for a location, with the same NWS -> Open-Meteo fallback as the home page
export async function hourlyFor(loc) {
    const provider = getProvider(loc);
    try {
        return await provider.getHourly(loc.lat, loc.lon);
    } catch (err) {
        if (provider !== domestic) throw err;
        return international.getHourly(loc.lat, loc.lon);
    }
}