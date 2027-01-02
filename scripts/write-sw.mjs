// Write dist/sw.js with the hashed files from this export. Never touch sitepack-drawings.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');

function walk(dir, files = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, files);
    else files.push(`/${path.relative(dist, full).split(path.sep).join('/')}`);
  }
  return files;
}

const precache = walk(dist)
  .filter((file) => file !== '/sw.js' && file !== '/vercel.json')
  .sort();
if (!precache.includes('/index.html')) {
  console.error('dist/index.html is missing, so the service worker cannot cache the shell.');
  process.exit(1);
}
const version = crypto.createHash('sha1').update(precache.join('\n')).digest('hex').slice(0, 12);

const source = `/* SitePack app shell. Drawing packs and Supabase responses are not stored here. */
const SHELL_CACHE = 'sitepack-shell-${version}';
const PRECACHE = ${JSON.stringify(precache)};

function requiredShellAsset(url) {
  return url === '/index.html' || /\\/_expo\\/static\\/js\\/web\\/entry-[^/]+\\.js$/.test(url);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      for (const url of PRECACHE) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error(url);
          await cache.put(url, response);
        } catch (error) {
          if (requiredShellAsset(url)) throw error;
        }
      }
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('sitepack-shell-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

function isSupabase(url) {
  return (
    url.hostname.endsWith('supabase.co') ||
    url.pathname.includes('/auth/v1/') ||
    url.pathname.includes('/rest/v1/') ||
    url.pathname.includes('/storage/v1/') ||
    url.pathname.includes('/functions/v1/')
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Leave Supabase and other origins to the browser. WebKit fails a proxied respondWith fetch.
  if (request.method !== 'GET' || url.origin !== self.location.origin || isSupabase(url)) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.open(SHELL_CACHE).then((cache) => cache.match('/index.html'))),
    );
    return;
  }
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const hit = await cache.match(request);
      if (hit) return hit;
      return fetch(request);
    }),
  );
});
`;

fs.writeFileSync(path.join(dist, 'sw.js'), source);
console.log(`Wrote dist/sw.js for shell cache sitepack-shell-${version} (${precache.length} files).`);
