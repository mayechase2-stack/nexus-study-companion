// NEXUS service worker — v24.73
// Network-FIRST: online users always get the freshest files (no stale-cache
// surprises), and a cached copy is kept only as an offline fallback.
// v24.72: also receives "Share → NEXUS" from the Android share sheet (manifest
// share_target): the shared files are kept in the 'nexus-share' cache for the app
// to pick up, then the app is opened at /?share-target=1.
const CACHE = 'nexus-v24.73';
const SHARE = 'nexus-share';

self.addEventListener('install', function (e) {
    self.skipWaiting();
});

self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== SHARE; })
                                   .map(function (k) { return caches.delete(k); }));
        }).then(function () { return self.clients.claim(); })
    );
});

async function takeShare(req) {
    var home = new URL('./?share-target=1', self.registration.scope).href;
    try {
        var form = await req.formData();
        var files = form.getAll('files').filter(function (f) { return f && typeof f === 'object' && f.size; }).slice(0, 12);
        var text = ['title', 'text', 'url'].map(function (k) { return form.get(k); }).filter(function (v) { return typeof v === 'string' && v.trim(); }).join('\n');
        var cache = await caches.open(SHARE);
        var old = await cache.keys(); for (var i = 0; i < old.length; i++) await cache.delete(old[i]);
        var meta = { at: Date.now(), text: text, files: [] };
        for (var j = 0; j < files.length; j++) {
            var f = files[j], key = '/__share/' + j;
            await cache.put(key, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
            meta.files.push({ key: key, name: f.name || ('Shared ' + (j + 1)), type: f.type || '' });
        }
        await cache.put('/__share/meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
    } catch (_) {}
    return Response.redirect(home, 303);
}

self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method === 'POST' && new URL(req.url).pathname.replace(/\/+$/, '').endsWith('/share-target')) { e.respondWith(takeShare(req)); return; }
    if (req.method !== 'GET') return;
    e.respondWith(
        fetch(req).then(function (res) {
            // Stash a fresh copy of successful same-origin responses for offline use.
            if (res && res.status === 200 && req.url.indexOf(self.location.origin) === 0) {
                var copy = res.clone();
                caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
            }
            return res;
        }).catch(function () {
            return caches.match(req);   // offline → serve cached copy if we have one
        })
    );
});
