const CACHE_NAME = "sudarshana-v3";
const STATIC_ASSETS = [
    "./",
    "./index.html",
    "./location.html",
    "./helpline.html",
    "./websites.html",
    "./about.html",
    "./style.css",
    "./app.js",
    "./manifest.json",
    "./logo.png"
];

function appUrl(path) {
    return new URL(path, self.registration.scope).href;
}

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(STATIC_ASSETS.map(appUrl)))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys
                    .filter((key) => key.startsWith("sudarshana-") && key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") {
        return;
    }

    const requestUrl = new URL(request.url);
    const scopeUrl = new URL(self.registration.scope);
    if (requestUrl.origin !== scopeUrl.origin || !requestUrl.pathname.startsWith(scopeUrl.pathname)) {
        return;
    }

    const relativePath = requestUrl.pathname.slice(scopeUrl.pathname.length);
    if (relativePath === "api" || relativePath.startsWith("api/")) {
        return;
    }

    const isStaticAsset = STATIC_ASSETS.some((asset) => appUrl(asset) === requestUrl.href);
    const isAppPage = request.mode === "navigate" && relativePath.endsWith(".html");
    if (!isStaticAsset && !isAppPage) {
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
            const response = await fetch(request);
            if (response.ok && response.type === "basic") {
                await cache.put(request, response.clone());
            }
            return response;
        } catch {
            return await cache.match(request)
                || await cache.match(appUrl("./index.html"));
        }
    })());
});
