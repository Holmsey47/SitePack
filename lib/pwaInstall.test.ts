import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ADD_HOME_HINT, isIosSafari, shouldShowAddHomeHint } from './pwaInstall.ts';

test('the home-screen hint is for iPhone Safari outside standalone mode', () => {
  assert.equal(isIosSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', false), true);
  assert.equal(isIosSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1', false), false);
  assert.equal(
    shouldShowAddHomeHint({
      os: 'web',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      standalone: true,
      dismissed: false,
    }),
    false
  );
  assert.equal(
    shouldShowAddHomeHint({
      os: 'web',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      standalone: false,
      dismissed: false,
    }),
    true
  );
  assert.equal(ADD_HOME_HINT.includes('Add to Home Screen'), true);
});

test('PWA files, html tags, and vercel static routes are in place', () => {
  const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8')) as {
    name: string;
    short_name: string;
    display: string;
    start_url: string;
    background_color: string;
    theme_color: string;
    icons: { src: string; sizes: string }[];
  };
  assert.equal(manifest.name, 'SitePack');
  assert.equal(manifest.short_name, 'SitePack');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.background_color, '#121820');
  assert.equal(manifest.theme_color, '#121820');
  assert.equal(manifest.icons.some((icon) => icon.sizes === '192x192'), true);
  assert.equal(manifest.icons.some((icon) => icon.sizes === '512x512'), true);
  assert.equal(fs.existsSync('public/apple-touch-icon.png'), true);
  assert.equal(fs.existsSync('public/icons/icon-192.png'), true);
  assert.equal(fs.existsSync('public/icons/icon-512.png'), true);

  const html = fs.readFileSync('app/+html.tsx', 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /theme-color/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /apple-mobile-web-app-status-bar-style/);
  assert.match(html, /apple-mobile-web-app-title/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /apple-touch-icon\.png/);
  assert.match(html, /no-referrer/);

  const vercel = fs.readFileSync('vercel.json', 'utf8');
  assert.match(vercel, /manifest/);
  assert.match(vercel, /apple-touch-icon/);
  assert.match(vercel, /icons/);
  assert.match(vercel, /application\/manifest\+json/);
  assert.match(vercel, /image\/png/);

  const home = fs.readFileSync('app/(app)/sites/index.tsx', 'utf8');
  const site = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  assert.match(home, /AddHomeHint/);
  assert.doesNotMatch(site, /Add to Home Screen/);
  assert.doesNotMatch(site, /AddHomeHint/);

  const upload = fs.readFileSync('app/(app)/sites/[siteId]/upload.tsx', 'utf8');
  assert.match(upload, /replaceId/);
  assert.match(upload, /commitDrawingFile/);
  const bulk = fs.readFileSync('components/bulk-upload.tsx', 'utf8');
  assert.match(bulk, /Choose folder/);
  assert.match(bulk, /Choose PDFs or ZIP/);
  assert.match(bulk, /Retry failed/);
  assert.match(bulk, /webkitGetAsEntry|collectDroppedFiles|BulkDropzone/);
});
