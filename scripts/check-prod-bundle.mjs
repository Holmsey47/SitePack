// Fails if a production web export still contains fixture seed secrets.
import fs from 'node:fs';
import path from 'node:path';
import { scanDirectory } from './check-js-bundle.mjs';

const root = path.resolve('dist');
const forbidden = [
  'owner@sitepack.test',
  'cm@sitepack.test',
  'amy@sitepack.test',
  'ben@sitepack.test',
  'chris@sitepack.test',
  'SitePack123!',
  'sitepack.dev.forceOffline',
];

if (!fs.existsSync(root)) {
  console.error('dist/ is missing. Run the production web export first.');
  process.exit(1);
}

const hits = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(js|html|json|css|map|txt)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const word of forbidden) {
      if (text.includes(word)) hits.push(`${full}: ${word}`);
    }
  }
}

walk(root);

if (hits.length > 0) {
  console.error('Production bundle contains seed credentials:');
  for (const hit of hits) console.error(hit);
  process.exit(1);
}

const vercelPath = path.join(root, 'vercel.json');
if (!fs.existsSync(vercelPath)) {
  console.error('dist/vercel.json is missing.');
  process.exit(1);
}

const vercel = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
const rewrites = Array.isArray(vercel.rewrites) ? vercel.rewrites : [];
const headers = Array.isArray(vercel.headers) ? vercel.headers : [];
const spaSource = '/((?!\\.well-known/|manifest\\.webmanifest$|apple-touch-icon\\.png$|icons/|sw\\.js$).*)';
const hasVendor = rewrites.some(
  (rule) => rule.source === '/assets/node_modules/(.*)' && rule.destination === '/assets/vendor_modules/$1'
);
const hasSpa = rewrites.some((rule) => rule.source === spaSource && rule.destination === '/index.html');
const swallowsWellKnown = rewrites.some((rule) => rule.source === '/(.*)' && rule.destination === '/index.html');
const hasReferrer = headers.some(
  (rule) =>
    rule.source === '/(.*)' &&
    Array.isArray(rule.headers) &&
    rule.headers.some((header) => header.key === 'Referrer-Policy' && header.value === 'no-referrer')
);
const hasAssetLinksType = headers.some(
  (rule) =>
    rule.source === '/.well-known/assetlinks.json' &&
    Array.isArray(rule.headers) &&
    rule.headers.some((header) => header.key === 'Content-Type' && header.value === 'application/json')
);

if (!hasVendor || !hasSpa || swallowsWellKnown || !hasReferrer || !hasAssetLinksType) {
  console.error(
    'dist/vercel.json needs the vendor rewrite, a SPA rewrite that excludes .well-known and PWA assets, Referrer-Policy: no-referrer, and Content-Type application/json for assetlinks.json.'
  );
  process.exit(1);
}

const pwaRequired = [
  'manifest.webmanifest',
  'apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
for (const relative of pwaRequired) {
  if (!fs.existsSync(path.join(root, relative))) {
    console.error(`dist/${relative} is missing.`);
    process.exit(1);
  }
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
if (manifest.name !== 'SitePack' || manifest.display !== 'standalone' || manifest.start_url !== '/') {
  console.error('dist/manifest.webmanifest is not the SitePack standalone manifest.');
  process.exit(1);
}
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (
  !indexHtml.includes('no-referrer') ||
  !indexHtml.includes('viewport-fit=cover') ||
  !indexHtml.includes('apple-mobile-web-app-capable') ||
  !indexHtml.includes('/manifest.webmanifest')
) {
  console.error('dist/index.html is missing PWA meta tags or no-referrer.');
  process.exit(1);
}

const assetPath = path.join(root, '.well-known/assetlinks.json');
if (!fs.existsSync(assetPath)) {
  console.error('dist/.well-known/assetlinks.json is missing.');
  process.exit(1);
}
const assetLinks = JSON.parse(fs.readFileSync(assetPath, 'utf8'));
const fingerprint =
  '83:C8:DD:E7:8A:3A:2B:A4:26:B6:CC:B4:DF:ED:CF:53:DC:DD:64:54:3C:28:11:A6:29:07:8F:07:49:16:57:B6';
const statement = Array.isArray(assetLinks)
  ? assetLinks.find(
      (row) =>
        Array.isArray(row.relation) &&
        row.relation.includes('delegate_permission/common.handle_all_urls') &&
        row.target?.namespace === 'android_app' &&
        row.target?.package_name === 'uk.sitepack.app' &&
        Array.isArray(row.target?.sha256_cert_fingerprints) &&
        row.target.sha256_cert_fingerprints.includes(fingerprint)
    )
  : null;
if (!statement) {
  console.error('dist/.well-known/assetlinks.json is missing uk.sitepack.app or the release fingerprint.');
  process.exit(1);
}

const roleHits = [];
function walkRoles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkRoles(full);
      continue;
    }
    if (!/\.(js|html)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (text.includes('service_role')) roleHits.push(full);
  }
}
walkRoles(root);
if (roleHits.length > 0) {
  console.error('Production bundle contains service_role:');
  for (const hit of roleHits) console.error(hit);
  process.exit(1);
}

const secretHits = scanDirectory(root);
if (secretHits.length > 0) {
  console.error('JS bundle contains a secret or a seed login:');
  for (const hit of secretHits) console.error(hit);
  process.exit(1);
}

const swPath = path.join(root, 'sw.js');
if (!fs.existsSync(swPath)) {
  console.error('dist/sw.js is missing.');
  process.exit(1);
}
const swText = fs.readFileSync(swPath, 'utf8');
const precacheMatch = swText.match(/const PRECACHE = (\[.*?\]);/);
if (!precacheMatch) {
  console.error('dist/sw.js is missing its precache list.');
  process.exit(1);
}
const precache = JSON.parse(precacheMatch[1]);
const missingPrecache = precache.filter((entry) => !fs.existsSync(path.join(root, entry.replace(/^\//, ''))));
if (missingPrecache.length > 0 || precache.some((entry) => entry.includes('/assets/node_modules/'))) {
  console.error('Service worker precache names a file that is not in the final dist:');
  for (const entry of missingPrecache) console.error(entry);
  process.exit(1);
}
if (!precache.includes('/index.html') || !precache.some((entry) => /\/_expo\/static\/js\/web\/entry-.*\.js$/.test(entry))) {
  console.error('Service worker precache must include index.html and the entry bundle.');
  process.exit(1);
}

console.log('Production bundle has no seed emails, seed password, or service_role.');
console.log('dist/vercel.json excludes .well-known from the SPA rewrite and serves assetlinks.json as JSON.');
