// Production web export. Fails closed when the hosted Supabase env is missing.
import { clientKeyMessage } from './anonKey.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

if (!url || !key.trim()) {
  console.error(
    'Production web build needs EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.'
  );
  process.exit(1);
}

if (process.env.EXPO_PUBLIC_USE_FIXTURES === '1') {
  console.error('Production web build must not set EXPO_PUBLIC_USE_FIXTURES.');
  process.exit(1);
}

const keyMessage = clientKeyMessage(process.env);
if (keyMessage) {
  console.error(keyMessage);
  process.exit(1);
}

process.env.EXPO_NO_DOTENV = '1';
const result = spawnSync('npx', ['expo', 'export', '--platform', 'web'], {
  stdio: 'inherit',
  env: process.env,
});

if ((result.status ?? 1) !== 0) {
  process.exit(result.status ?? 1);
}

// Production deploys the prebuilt dist, not the repo root. Copy the SPA
// rewrites and the Referrer-Policy header into that bundle.
const source = path.resolve('vercel.json');
const target = path.resolve('dist/vercel.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(source, target);
console.log('Wrote dist/vercel.json from vercel.json.');

// Expo export copies public/ into dist, including dot directories. Copy
// assetlinks again so a later export change cannot drop Digital Asset Links.
const assetLinks = path.resolve('public/.well-known/assetlinks.json');
if (!fs.existsSync(assetLinks)) {
  console.error('public/.well-known/assetlinks.json is missing.');
  process.exit(1);
}
const distWellKnown = path.resolve('dist/.well-known');
fs.mkdirSync(distWellKnown, { recursive: true });
fs.copyFileSync(assetLinks, path.join(distWellKnown, 'assetlinks.json'));
console.log('Wrote dist/.well-known/assetlinks.json from public/.well-known/assetlinks.json.');

const pwaFiles = [
  'manifest.webmanifest',
  'apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
for (const relative of pwaFiles) {
  const from = path.resolve('public', relative);
  if (!fs.existsSync(from)) {
    console.error(`public/${relative} is missing.`);
    process.exit(1);
  }
  const to = path.resolve('dist', relative);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
console.log('Wrote PWA manifest and icons into dist/.');

// web.output is "single", so Expo export does not apply app/+html.tsx.
// Stamp the PWA tags into the built shell so iPhone Safari sees them before JS.
const indexPath = path.resolve('dist/index.html');
if (!fs.existsSync(indexPath)) {
  console.error('dist/index.html is missing.');
  process.exit(1);
}
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(
  /<meta name="viewport" content="[^"]*"\s*\/>/,
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, shrink-to-fit=no" />'
);
const headTags = [
  '<meta name="referrer" content="no-referrer" />',
  '<meta name="theme-color" content="#121820" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  '<meta name="apple-mobile-web-app-title" content="SitePack" />',
  '<link rel="manifest" href="/manifest.webmanifest" />',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
];
for (const tag of headTags) {
  if (!html.includes(tag)) html = html.replace('</head>', `    ${tag}\n  </head>`);
}
fs.writeFileSync(indexPath, html);
console.log('Wrote PWA meta tags into dist/index.html.');

// Deploy serves vendor_modules. Rename before the service worker records asset names.
const nodeModulesAssets = path.resolve('dist/assets/node_modules');
const vendorModulesAssets = path.resolve('dist/assets/vendor_modules');
if (fs.existsSync(nodeModulesAssets)) {
  fs.rmSync(vendorModulesAssets, { recursive: true, force: true });
  fs.renameSync(nodeModulesAssets, vendorModulesAssets);
  const rewriteRoot = path.resolve('dist');
  const rewrite = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) {
        rewrite(full);
        continue;
      }
      if (name === 'vercel.json' || name === 'sw.js') continue;
      if (!/\.(js|html|css|json|webmanifest)$/.test(name)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (!text.includes('/assets/node_modules/')) continue;
      fs.writeFileSync(full, text.split('/assets/node_modules/').join('/assets/vendor_modules/'));
    }
  };
  rewrite(rewriteRoot);
  console.log('Renamed dist/assets/node_modules to dist/assets/vendor_modules.');
}

const sw = spawnSync(process.execPath, ['scripts/write-sw.mjs'], { stdio: 'inherit' });
if ((sw.status ?? 1) !== 0) process.exit(sw.status ?? 1);
