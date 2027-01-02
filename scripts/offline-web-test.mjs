// Headless offline check against the production web export and a mocked Supabase.
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const dist = path.resolve('dist');
const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const supabaseHost = 'example.supabase.co';

const USER = '44444444-4444-4444-4444-444444444444';
const COMPANY = '11111111-1111-1111-1111-111111111111';
const SITE = '66666666-6666-6666-6666-666666666666';
const DRAWINGS = [
  {
    id: '99999999-9999-9999-9999-999999999991',
    site_id: SITE,
    title: 'Ground floor plan',
    sheet_number: 'A-101',
    revision: 'C',
    dated: '2026-10-02',
    is_current: true,
    supersedes_id: null,
    storage_path: `${COMPANY}/${SITE}/a.pdf`,
    file_size_bytes: 400,
    content_type: 'application/pdf',
    uploaded_by: USER,
    created_at: '2026-10-02T10:00:00.000Z',
    updated_at: '2026-10-02T10:00:00.000Z',
    folder: 'Set out plans',
    level: null,
  },
  {
    id: '99999999-9999-9999-9999-999999999993',
    site_id: SITE,
    title: 'First floor plan',
    sheet_number: 'A-102',
    revision: 'A',
    dated: '2026-10-01',
    is_current: true,
    supersedes_id: null,
    storage_path: `${COMPANY}/${SITE}/b.pdf`,
    file_size_bytes: 400,
    content_type: 'application/pdf',
    uploaded_by: USER,
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: '2026-10-03T10:00:00.000Z',
    folder: 'Set out plans',
    level: null,
  },
];

const person = {
  id: USER,
  auth_user_id: USER,
  company_id: COMPANY,
  role: 'operative',
  trade: null,
  display_name: 'Amy Keane',
  email: 'amy@sitepack.test',
  phone: null,
  username: null,
  password_reset_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const site = {
  id: SITE,
  company_id: COMPANY,
  name: 'Oakfield School',
  address_line: 'Oak Road',
  main_contractor: null,
  what_it_is: null,
  archived_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-10-03T10:00:00.000Z',
};

let cachedPdf = null;

async function pdfBytes() {
  if (cachedPdf) return cachedPdf;
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Oak sheet', { x: 40, y: 150, size: 18, font });
  cachedPdf = Buffer.from(await doc.save());
  return cachedPdf;
}

function jwt() {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: USER,
    role: 'authenticated',
    email: person.email,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}

function sessionBody() {
  return {
    access_token: jwt(),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'refresh-amy',
    user: {
      id: USER,
      aud: 'authenticated',
      role: 'authenticated',
      email: person.email,
      app_metadata: {},
      user_metadata: {},
    },
  };
}

function mime(file) {
  if (file.endsWith('.html')) return 'text/html';
  if (file.endsWith('.js')) return 'text/javascript';
  if (file.endsWith('.css')) return 'text/css';
  if (file.endsWith('.json') || file.endsWith('.webmanifest')) return 'application/json';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.ttf')) return 'font/ttf';
  if (file.endsWith('.pdfjs')) return 'text/plain';
  return 'application/octet-stream';
}

function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', origin);
    const relative = decodeURIComponent(url.pathname);
    const file = path.join(dist, relative === '/' ? 'index.html' : relative);
    if (file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': mime(file) });
      res.end(fs.readFileSync(file));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(fs.readFileSync(path.join(dist, 'index.html')));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

let mockOffline = false;
let mockHits = 0;
const proxyPort = 4180;
const mockPort = 8443;

function ensureMockCert() {
  if (fs.existsSync('/tmp/sitepack-mock-key.pem') && fs.existsSync('/tmp/sitepack-mock-cert.pem')) return;
  const made = spawnSync(
    'openssl',
    [
      'req', '-x509', '-newkey', 'rsa:2048',
      '-keyout', '/tmp/sitepack-mock-key.pem',
      '-out', '/tmp/sitepack-mock-cert.pem',
      '-days', '2', '-nodes', '-subj', '/CN=example.supabase.co',
    ],
    { stdio: 'ignore' },
  );
  if ((made.status ?? 1) !== 0) throw new Error('Could not create the local mock certificate.');
}

function startMockSupabase() {
  ensureMockCert();
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  };
  const server = createHttpsServer(
    {
      key: fs.readFileSync('/tmp/sitepack-mock-key.pem'),
      cert: fs.readFileSync('/tmp/sitepack-mock-cert.pem'),
    },
    async (req, res) => {
      if (mockOffline) {
        req.destroy();
        return;
      }
      mockHits += 1;
      const url = new URL(req.url ?? '/', `https://${supabaseHost}`);
      const send = (status, headers, body) => {
        res.writeHead(status, { ...cors, ...headers });
        res.end(body);
      };
      const json = (body, status = 200) => send(status, { 'Content-Type': 'application/json' }, JSON.stringify(body));
      if (req.method === 'OPTIONS') return send(204, {}, '');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const postData = Buffer.concat(chunks).toString('utf8');
      const request = { method: () => req.method, headers: () => req.headers, postData: () => postData };
      const route = {
        fulfill: async ({ status = 200, headers = {}, body = '' }) => send(status, headers, body),
      };
      void route;

    if (url.pathname === '/auth/v1/token') return json(sessionBody());
    if (url.pathname === '/auth/v1/user') return json(sessionBody().user);
    if (url.pathname === '/auth/v1/logout') return json({});
    if (url.pathname === '/rest/v1/rpc/my_person') return json(person);
    if (url.pathname === '/rest/v1/rpc/site_pack_manifest') {
      return json(
        DRAWINGS.map((drawing) => ({
          drawing_id: drawing.id,
          title: drawing.title,
          sheet_number: drawing.sheet_number,
          revision: drawing.revision,
          dated: drawing.dated,
          file_size_bytes: drawing.file_size_bytes,
          content_type: drawing.content_type,
          storage_path: drawing.storage_path,
          level: drawing.level,
        })),
      );
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return json([]);
    if (url.pathname === '/rest/v1/site_assignments') return json([{ site_id: SITE }]);
    if (url.pathname === '/rest/v1/sites') {
      const single = String(request.headers().accept ?? '').includes('vnd.pgrst.object');
      return json(single ? site : [site]);
    }
    if (url.pathname === '/rest/v1/drawings') {
      const single = String(request.headers().accept ?? '').includes('vnd.pgrst.object');
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const row = DRAWINGS.find((drawing) => drawing.id === id) ?? DRAWINGS[0];
      return json(single ? row : DRAWINGS);
    }
    if (url.pathname === '/rest/v1/drawing_requests') return json([]);
    if (url.pathname.startsWith('/rest/v1/')) return json([]);
    if (url.pathname.includes('/storage/v1/object/sign') || url.pathname.includes('/object/sign/')) {
      if (request.method() === 'POST' && url.pathname.endsWith('/sign/drawings')) {
        const body = JSON.parse(request.postData() || '{}');
        const paths = body.paths ?? [];
        return json(
          paths.map((item) => ({
            error: null,
            path: item,
            signedURL: `/object/sign/drawings/${item}?token=mock`,
            signedUrl: `/object/sign/drawings/${item}?token=mock`,
          })),
        );
      }
      if (url.pathname.includes('/object/sign/drawings') && request.method() === 'POST' && !url.searchParams.get('token')) {
        const body = JSON.parse(request.postData() || '{}');
        if (Array.isArray(body.paths)) {
          return json(
            body.paths.map((item) => ({
              error: null,
              path: item,
              signedURL: `/object/sign/drawings/${item}?token=mock`,
              signedUrl: `https://${supabaseHost}/storage/v1/object/sign/drawings/${item}?token=mock`,
            })),
          );
        }
        const objectPath = url.pathname.split('/storage/v1/object/sign/drawings/')[1] ?? DRAWINGS[0].storage_path;
        return json({ signedURL: `/object/sign/drawings/${objectPath}?token=mock` });
      }
      return send(200, { 'Content-Type': 'application/pdf' }, await pdfBytes());
    }
    if (url.pathname.includes('/storage/v1/')) {
      return send(200, { 'Content-Type': 'application/pdf' }, await pdfBytes());
    }
    return json({});
    },
  );
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(mockPort, '127.0.0.1', () => resolve(server));
  });
}

function startProxy() {
  const proxy = net.createServer((client) => {
    client.once('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (text.startsWith('CONNECT ')) {
        const target = text.split(' ')[1] ?? '';
        if (!target.startsWith(`${supabaseHost}:`)) {
          client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
          return;
        }
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        const upstream = net.connect(mockPort, '127.0.0.1');
        client.pipe(upstream);
        upstream.pipe(client);
        upstream.on('error', () => client.end());
        client.on('error', () => upstream.end());
        return;
      }
      const first = text.split('\r\n')[0] ?? '';
      const target = first.split(' ')[1] ?? '';
      let url;
      try {
        url = new URL(target);
      } catch {
        client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return;
      }
      const upstream = net.connect(Number(url.port || 80), url.hostname, () => {
        const rewritten = text.replace(target, `${url.pathname}${url.search}`);
        upstream.write(rewritten);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.on('error', () => client.end());
    });
  });
  return new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(proxyPort, '127.0.0.1', () => resolve(proxy));
  });
}

async function signIn(page) {
  await page.goto(`${origin}/login`, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('you@company.test').fill('amy@sitepack.test');
  await page.getByPlaceholder('Your password').fill('SitePack123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  try {
    await page.getByText('Oakfield School').waitFor({ timeout: 20000 });
  } catch (error) {
    const text = await page.locator('body').innerText();
    throw new Error(`Sign in did not reach the site list. Page: ${text.slice(0, 300)}`);
  }
}

const consoleErrorsByPage = new WeakMap();

function watchPage(page) {
  const consoleErrors = [];
  consoleErrorsByPage.set(page, consoleErrors);
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (request) => {
    consoleErrors.push(`${request.url()} ${request.failure()?.errorText ?? ''}`.trim());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
}

async function assertSheet(page, label) {
  const frame = page.frameLocator('iframe[title="drawing"]');
  try {
    await frame.locator('canvas').waitFor({ timeout: 20000 });
  } catch (error) {
    const text = await page.locator('body').innerText();
    const frames = page.frames().map((frame) => frame.url());
    const frameText = await page.frameLocator('iframe[title="drawing"]').locator('body').innerText().catch((err) => String(err));
    const cacheInfo = await page.evaluate(async () => {
      const names = await caches.keys();
      const pdfjs = await caches.open('sitepack-pdfjs');
      const drawings = await caches.open('sitepack-drawings');
      const lib = await pdfjs.match('https://sitepack.cache/offline/pdfjs/pdf.min.pdfjs');
      const worker = await pdfjs.match('https://sitepack.cache/offline/pdfjs/pdf.worker.min.pdfjs');
      return {
        names,
        drawings: (await drawings.keys()).map((req) => req.url),
        lib: lib ? (await lib.text()).slice(0, 40) : null,
        worker: worker ? (await worker.text()).includes('pdfjsWorker') : null,
        libLen: lib ? (await (await pdfjs.match('https://sitepack.cache/offline/pdfjs/pdf.min.pdfjs')).text()).length : 0,
      };
    });
    await page.screenshot({ path: `/opt/cursor/artifacts/offline_fail_${label.replace(/\W+/g, '_')}.png` });
    throw new Error(`${label}: canvas missing. Page text: ${text.slice(0, 300)} frame: ${frameText.slice(0, 200)} frames: ${frames.join(',')} cache: ${JSON.stringify(cacheInfo)} console: ${(consoleErrorsByPage.get(page) ?? []).join(' | ')}`);
  }
  const text = await page.locator('body').innerText();
  const frameText = await frame.locator('body').innerText().catch(() => '');
  if (
    text.includes('Could not open the sheet.') ||
    text.includes('No signal') ||
    frameText.includes('Could not open the sheet.')
  ) {
    throw new Error(`${label}: viewer showed an offline failure`);
  }
}

async function downloadPack(page) {
  await page.getByText('Oakfield School').click();
  await page.getByText('Drawings', { exact: true }).click();
  await page.getByRole('button', { name: 'Save drawings for offline' }).click();
  await page.getByText('Saved for offline').waitFor({ timeout: 30000 });
  await page.getByText('Saved inside SitePack. Open them here with no signal.').waitFor();
}

async function runBrowser(browserType, name) {
  const browser = await browserType.launch({
    executablePath: name === 'chromium' ? '/usr/bin/google-chrome-stable' : undefined,
    headless: true,
    proxy: { server: `http://127.0.0.1:${proxyPort}` },
    args: name === 'chromium' ? ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors'] : [],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  watchPage(page);
  mockOffline = false;
  const hitsBefore = mockHits;
  await signIn(page);
  if (mockHits <= hitsBefore) throw new Error(`${name}: the mocked Supabase was not reached during sign-in`);
  await downloadPack(page);
  await page.getByText('Set out plans').click();
  await page.getByText('Ground floor plan').click();
  const onlineFrame = await page.frameLocator('iframe[title="drawing"]').locator('body').innerText().catch((err) => String(err));
  const onlineCanvas = await page.frameLocator('iframe[title="drawing"]').locator('canvas').count();
  const pdfHead = await page.evaluate(async () => {
    const cache = await caches.open('sitepack-drawings');
    const hit = await cache.match('https://sitepack.cache/offline/drawings/99999999-9999-9999-9999-999999999991/C.pdf');
    if (!hit) return null;
    const bytes = new Uint8Array(await hit.arrayBuffer());
    return { size: bytes.length, head: String.fromCharCode(...bytes.slice(0, 8)), type: hit.headers.get('content-type') };
  });
  if (onlineCanvas < 1 || !pdfHead || pdfHead.head !== '%PDF-1.7') {
    throw new Error(`${name}: online sheet did not render before the offline checks`);
  }
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  mockOffline = true;
  await context.setOffline(true);

  await page.getByText('Set out plans').click();
  await page.getByText('Ground floor plan').click();
  await assertSheet(page, `${name} folder`);
  await page.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_folder.png` });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByPlaceholder('Search drawings').waitFor();
  await page.getByText('Set out plans').waitFor();

  await page.getByPlaceholder('Search drawings').fill('first floor');
  await page.getByText('First floor plan').click();
  await assertSheet(page, `${name} search`);
  await page.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_search.png` });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByPlaceholder('Search drawings').fill('');
  await page.getByText('Set out plans').waitFor();

  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Latest drawings' }).click();
  await page.getByText('First floor plan').click();
  await assertSheet(page, `${name} latest`);
  await page.getByRole('button', { name: 'Back' }).click();
  if (await page.getByPlaceholder('Search drawings').count()) {
    throw new Error(`${name}: Job home still shows Search drawings`);
  }

  await page.getByText('Drawings', { exact: true }).click();
  await page.getByText('Set out plans').waitFor();
  const drawingsText = await page.locator('body').innerText();
  await page.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_drawings.png` });
  if (!drawingsText.includes('Set out plans') || drawingsText.includes('No drawings yet')) {
    throw new Error(`${name}: Drawings page did not show saved folders. Page: ${drawingsText.slice(0, 400)}`);
  }
  if (!drawingsText.includes('Saved for offline')) throw new Error(`${name}: Saved for offline missing`);
  if (!drawingsText.includes('Saved inside SitePack. Open them here with no signal.')) {
    throw new Error(`${name}: saved-inside line missing`);
  }
  if (!drawingsText.includes('Update saved drawings')) throw new Error(`${name}: Update saved drawings missing`);
  await page.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_drawings.png` });

  await page.goto(`${origin}/sites/${SITE}`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Oakfield School').waitFor({ timeout: 20000 });
  if (await page.getByPlaceholder('Search drawings').count()) {
    throw new Error(`${name}: Job home still shows Search drawings after reload`);
  }
  await page.getByText('Drawings', { exact: true }).click();
  await page.getByPlaceholder('Search drawings').fill('ground floor');
  await page.getByRole('button', { name: /Ground floor plan A-101/ }).click();
  await assertSheet(page, `${name} reload`);
  const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.evaluate(() => {
    const marker = { shared: false };
    window.__sitepackShare = marker;
    const nav = navigator;
    if (typeof nav.share === 'function') {
      const original = nav.share.bind(nav);
      nav.share = async (data) => {
        marker.shared = true;
        return original(data);
      };
    }
  });
  await page.getByRole('button', { name: 'Share / Save to phone' }).click();
  const download = await downloadPromise;
  const shared = await page.evaluate(() => Boolean(window.__sitepackShare?.shared));
  if (!download && !shared) throw new Error(`${name}: Share / Save to phone did not download or share`);
  if (download) {
    const filename = download.suggestedFilename().replaceAll('_', ' ');
    if (!filename.includes('Ground floor plan') || !filename.includes('A-101') || !filename.includes('Rev C')) {
      throw new Error(`${name}: share download name was ${download.suggestedFilename()}`);
    }
  }
  await page.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_reload.png` });
  await context.close();

  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const cold = await fresh.newPage();
  cold.setDefaultTimeout(25000);
  watchPage(cold);
  mockOffline = false;
  const coldHits = mockHits;
  await signIn(cold);
  if (mockHits <= coldHits) throw new Error(`${name}: the mocked Supabase was not reached before the never-opened case`);
  await downloadPack(cold);
  mockOffline = true;
  await fresh.setOffline(true);
  await cold.getByText('Set out plans').click();
  await cold.getByText('Ground floor plan').click();
  await assertSheet(cold, `${name} never opened before offline`);
  await cold.screenshot({ path: `/opt/cursor/artifacts/offline_${name}_never_opened.png` });
  await fresh.close();
  await browser.close();
  console.log(`${name} ${browser.version()}: offline folder, search, latest, drawings, reload, and never-opened sheet passed`);
}

console.log(`playwright-core ${JSON.parse(fs.readFileSync('node_modules/playwright-core/package.json', 'utf8')).version}`);
const server = await startServer();
const mock = await startMockSupabase();
const proxy = await startProxy();
try {
  await runBrowser(chromium, 'chromium');
  await runBrowser(webkit, 'webkit');
} finally {
  server.close();
  mock.close();
  proxy.close();
}
