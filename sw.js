
const CACHE_NAME = 'formation-cache-v5';

const APP_SHELL = [
    './',
    './index.html',
    './map.html',
    './style.css',
    './manifest.json',
    './index.js',
    './map.js',
    './providers.js',
    './weatherUS.js',
    './weatherINT.js',

    // Branding
    './formationLogo.png',
    './formationLogoWhite.png',
    './180.png',
    './256.png',
    './assets/Screenshot1.png',
    './assets/Screenshot2.png',

    // Icons
    './icons/cloud-exclamation-point.svg',
    './icons/cloud-fog.svg',
    './icons/cloud-lightning.svg',
    './icons/cloud-moon.svg',
    './icons/cloud-rain-wind.svg',
    './icons/cloud-snow.svg',
    './icons/cloud-sun.svg',
    './icons/cloud.svg',
    './icons/droplet.svg',
    './icons/droplets.svg',
    './icons/eye.svg',
    './icons/info.svg',
    './icons/map.svg',
    './icons/moon-star.svg',
    './icons/noLocation.svg',
    './icons/snowflake.svg',
    './icons/sun.svg',
    './icons/thermometer-droplets.svg',
    './icons/thermometer.svg',
    './icons/wind.svg'
];

self.addEventListener('install', event => {
    console.log('Formation: Installing service worker.');

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    console.log('Formation: Activating service worker.');

    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key =>
                        key.startsWith('formation-cache-') &&
                        key !== CACHE_NAME
                    )
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    if (
        request.method !== 'GET' ||
        url.origin !== self.location.origin
    ) {
        return;
    }

    event.respondWith(
        caches.match(request).then(cachedResponse => {
            if (cachedResponse) {
                return cachedResponse;
            }

            return fetch(request)
                .then(response => {
                    if (response && response.ok) {
                        const responseClone = response.clone();

                        event.waitUntil(
                            caches.open(CACHE_NAME)
                                .then(cache =>
                                    cache.put(request, responseClone)
                                )
                        );
                    }

                    return response;
                })
                .catch(() => {
                    if (request.mode === 'navigate') {
                        return caches.match('./index.html');
                    }

                    return new Response('Offline', {
                        status: 503,
                        statusText: 'Service Unavailable'
                    });
                });
        })
    );
});
