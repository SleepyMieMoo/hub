// Hub — a tiny local server for your personal tool hub.
// No dependencies: run it with `node server.js` (or double-click "Start Hub.bat").
// It only listens on this computer (127.0.0.1) and only answers requests that
// come from the Hub page itself. Phone Drop (lib/drop.js) is the one exception: while
// you have it switched on, it opens a separate, very small server to your Wi-Fi.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const jobs = require('./lib/jobs');
const tools = require('./lib/tools');
const media = require('./lib/media');
const grab = require('./lib/grab');
const drop = require('./lib/drop');

const argv = process.argv.slice(2);
const flag = (name) => argv.includes('--' + name);
const option = (name) => { const i = argv.indexOf('--' + name); return i !== -1 && argv[i + 1] ? argv[i + 1] : null; };

const HOST = '127.0.0.1';
const PORT = Number(option('port') || process.env.HUB_PORT) || 4747;
const PUBLIC = path.join(__dirname, 'public');
const CONFIG = path.join(__dirname, 'hub-config.json');
const WORK = path.join(os.tmpdir(), 'hub-work');
const ORIGINS = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];

/* ---------- settings ---------- */

let config = {};
try { config = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { config = {}; }
const outOverride = option('out') ? path.resolve(option('out')) : null;
const defaultOut = () => path.join(os.homedir(), 'Downloads');
const outDir = () => outOverride || config.outDir || defaultOut();

function saveConfig() { fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2)); }

/* ---------- uploads (files you drop on the converter) ---------- */

const uploads = new Map(); // id -> { path, dir, name, size, info, at }

async function dropUpload(id) {
  const up = uploads.get(id);
  if (!up) return;
  uploads.delete(id);
  await fs.promises.rm(up.dir, { recursive: true, force: true }).catch(() => {});
}

setInterval(() => {
  const cutoff = Date.now() - 3 * 60 * 60 * 1000;
  for (const [id, up] of uploads) if (up.at < cutoff) dropUpload(id);
}, 15 * 60 * 1000).unref();

function receiveUpload(req, name) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomBytes(8).toString('hex');
    const dir = path.join(WORK, id);
    const ext = (path.extname(name).match(/^\.[a-z0-9]{1,8}$/i) || [''])[0];
    const file = path.join(dir, 'input' + ext);
    fs.mkdirSync(dir, { recursive: true });
    const out = fs.createWriteStream(file);
    let size = 0;
    const abort = (err) => { out.destroy(); fs.rm(dir, { recursive: true, force: true }, () => {}); reject(err); };
    req.on('data', (chunk) => { size += chunk.length; });
    req.on('aborted', () => abort(new Error('Upload was interrupted.')));
    req.on('error', abort);
    out.on('error', abort);
    out.on('finish', () => resolve({ id, dir, path: file, name, size, at: Date.now(), info: null }));
    req.pipe(out);
  });
}

/* ---------- small http helpers ---------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

function readJson(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}); } catch { reject(new HttpError(400, 'Bad JSON')); }
    });
    req.on('error', reject);
  });
}

/** Only the Hub page on this computer may talk to the API. */
function trusted(req, isApi) {
  const host = String(req.headers.host || '').toLowerCase();
  if (host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}`) return false;
  const origin = req.headers.origin;
  if (origin && !ORIGINS.includes(origin)) return false;
  if (!isApi) return true;
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-hub'] !== '1') return false;
  return true;
}

/* ---------- static files ---------- */

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json', '.woff2': 'font/woff2',
};
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:", "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:", "media-src 'self' blob:",
  "connect-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ');

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'Bad path'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Forbidden');
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { send(res, 404, 'Not found'); return; }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': CSP,
      'referrer-policy': 'no-referrer',
      // Lets the background remover use several CPU cores (needs an "isolated" page).
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'credentialless',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- opening things on the desktop ---------- */

function reveal(target, select) {
  if (tools.WIN) {
    const arg = select ? `/select,"${target}"` : `"${target}"`;
    spawn('explorer.exe', [arg], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', select ? ['-R', target] : [target], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } else {
    spawn('xdg-open', [select ? path.dirname(target) : target], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
}

function openBrowser(url) {
  if (tools.WIN) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

/* ---------- api ---------- */

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;
  const jobMatch = /^\/api\/jobs\/([0-9a-f]{16})(\/cancel)?$/.exec(url.pathname);

  if (route === 'GET /api/ping') return send(res, 200, { app: 'hub' });

  if (route === 'GET /api/status') {
    return send(res, 200, {
      app: 'hub', platform: process.platform, tools: await tools.status(), catalog: tools.CATALOG,
      outDir: outDir(), defaultOutDir: defaultOut(), outDirLocked: !!outOverride,
    });
  }

  if (route === 'POST /api/settings') {
    const body = await readJson(req);
    if (outOverride) throw new HttpError(400, 'The save folder was fixed when Hub was started (--out).');
    const wanted = String(body.outDir || '').trim();
    if (!wanted) { delete config.outDir; saveConfig(); return send(res, 200, { outDir: outDir() }); }
    if (!path.isAbsolute(wanted)) throw new HttpError(400, 'Type the full folder path, for example C:\\Users\\you\\Music');
    try {
      await fs.promises.mkdir(wanted, { recursive: true });
      await fs.promises.access(wanted, fs.constants.W_OK);
    } catch { throw new HttpError(400, 'Hub cannot write to that folder. Pick another one.'); }
    config.outDir = path.normalize(wanted);
    saveConfig();
    return send(res, 200, { outDir: outDir() });
  }

  if (route === 'POST /api/upload') {
    const name = media.safeName(url.searchParams.get('name') || 'file');
    const up = await receiveUpload(req, name);
    up.info = await media.probe(up.path).catch(() => null);
    uploads.set(up.id, up);
    return send(res, 200, { id: up.id, name: up.name, size: up.size, info: up.info });
  }

  if (route === 'POST /api/upload/release') {
    const body = await readJson(req);
    await dropUpload(String(body.id || ''));
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /api/media/convert') {
    const body = await readJson(req);
    const up = uploads.get(String(body.uploadId || ''));
    if (!up) throw new HttpError(404, 'That file is no longer loaded — add it again.');
    up.at = Date.now();
    const job = await media.convert(up, body.options || {}, outDir());
    return send(res, 200, jobs.view(job));
  }

  if (route === 'POST /api/media/compress') {
    const body = await readJson(req);
    const up = uploads.get(String(body.uploadId || ''));
    if (!up) throw new HttpError(404, 'That file is no longer loaded — add it again.');
    up.at = Date.now();
    return send(res, 200, jobs.view(await media.compress(up, body, outDir())));
  }

  if (route === 'GET /api/drop') return send(res, 200, drop.view());
  if (route === 'POST /api/drop/start') {
    const body = await readJson(req);
    return send(res, 200, await drop.start({ ip: String(body.ip || ''), folder: path.join(outDir(), 'Phone Drop'), work: WORK }));
  }
  if (route === 'POST /api/drop/stop') { await drop.stop(null); return send(res, 200, drop.view()); }
  if (route === 'POST /api/drop/add') return send(res, 200, await drop.offer(req, url.searchParams.get('name') || 'file'));
  if (route === 'POST /api/drop/remove') { const body = await readJson(req); return send(res, 200, await drop.withdraw(String(body.id || ''))); }
  if (route === 'POST /api/drop/folder') {
    const folder = path.join(outDir(), 'Phone Drop');
    await fs.promises.mkdir(folder, { recursive: true });
    reveal(folder, false);
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /api/grab/info') {
    const body = await readJson(req);
    return send(res, 200, await grab.info(body.url));
  }

  if (route === 'POST /api/grab/download') {
    const body = await readJson(req);
    return send(res, 200, jobs.view(await grab.download(body, outDir())));
  }

  if (route === 'POST /api/ytdlp/update') return send(res, 200, jobs.view(await grab.update()));

  if (route === 'POST /api/install') {
    const body = await readJson(req);
    const what = String(body.what || '');
    if (!tools.CATALOG[what]) throw new HttpError(400, 'Unknown component');
    const job = jobs.create('install', 'Install ' + tools.CATALOG[what].name);
    tools.install(what, job).then(() => jobs.done(job, tools.CATALOG[what].name + ' is ready')).catch((err) => jobs.fail(job, err));
    return send(res, 200, jobs.view(job));
  }

  if (jobMatch) {
    const job = jobs.get(jobMatch[1]);
    if (!job) throw new HttpError(404, 'That job is gone (Hub was restarted?).');
    if (req.method === 'GET' && !jobMatch[2]) return send(res, 200, jobs.view(job));
    if (req.method === 'POST' && jobMatch[2]) { jobs.cancel(job); return send(res, 200, jobs.view(job)); }
  }

  if (route === 'POST /api/reveal') {
    const body = await readJson(req);
    const job = body.jobId ? jobs.get(String(body.jobId)) : null;
    const out = job && job.outputs[Number(body.index) || 0];
    if (out && fs.existsSync(out.path)) reveal(out.path, true);
    else { await fs.promises.mkdir(outDir(), { recursive: true }); reveal(outDir(), false); }
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /api/quit') {
    send(res, 200, { ok: true });
    setTimeout(shutdown, 150);
    return undefined;
  }

  throw new HttpError(404, 'No such endpoint');
}

/* ---------- server ---------- */

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, `http://${HOST}:${PORT}`); } catch { send(res, 400, 'Bad request'); return; }
  const isApi = url.pathname.startsWith('/api/');
  if (!trusted(req, isApi)) { send(res, 403, { error: 'Forbidden' }); return; }

  if (isApi) {
    api(req, res, url).catch((err) => {
      if (res.headersSent) { res.end(); return; }
      if (!(err instanceof HttpError)) console.error('[hub]', err.message);
      send(res, err.status || 400, { error: err.message || 'Something went wrong' });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'Method not allowed'); return; }
  try { serveStatic(req, res, url.pathname); } catch (err) { send(res, err.status || 500, err.message); }
});

function shutdown() {
  server.close();
  drop.stop(null);
  fs.rmSync(WORK, { recursive: true, force: true });
  process.exit(0);
}

server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE') { console.error(err); process.exit(1); }
  // Something already has the port. If it is Hub, just show it.
  let ours = false;
  try { ours = (await (await fetch(`http://${HOST}:${PORT}/api/ping`)).json()).app === 'hub'; } catch { ours = false; }
  if (ours) {
    console.log(`Hub is already running at http://localhost:${PORT}`);
    if (flag('open')) openBrowser(`http://localhost:${PORT}`);
    process.exit(0);
  }
  console.error(`Port ${PORT} is being used by another program. Start Hub with a different one: node server.js --port 4848`);
  process.exit(1);
});

fs.rmSync(WORK, { recursive: true, force: true }); // leftovers from a previous run
server.listen(PORT, HOST, () => {
  console.log(`Hub is running at http://localhost:${PORT}  (Ctrl+C to stop)`);
  console.log(`Saving files to ${outDir()}`);
  if (flag('open')) openBrowser(`http://localhost:${PORT}`);
  tools.status().catch(() => {}); // get the slow first check of ffmpeg and yt-dlp out of the way
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
