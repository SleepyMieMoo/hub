// Phone Drop — a second, tiny server that phones on the same Wi-Fi can reach.
//
// It is off until you press Start, and it only ever does four things: show one page,
// list the files you picked, hand those files over, and accept files from the phone.
// None of Hub's other features are reachable through it. Every address starts with a
// random code, and it switches itself off after a while without a transfer.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dgram = require('dgram');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { safeName, uniquePath } = require('./media');

const PORT = 4750;
const IDLE_MS = 30 * 60 * 1000;
const MAX_WRONG = 200; // wrong addresses before it assumes someone is guessing and closes
const KEEP_FREE = 500 * 1024 * 1024;
const PAGE = path.join(__dirname, 'drop-page.html');

let drop = null; // the running session, or null
let lastStop = null; // why the previous one ended

/** IPv4 addresses other devices might reach this PC on; the one used for the internet comes first. */
async function addresses() {
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) all.push({ ip: a.address, name });
  }
  // "Connecting" a UDP socket sends nothing; it only asks Windows which address it would use.
  const main = await new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const finish = (v) => { try { s.close(); } catch { /* closed */ } resolve(v); };
    s.on('error', () => finish(null));
    s.connect(53, '8.8.8.8', () => finish(s.address().address));
  });
  return all.sort((a, b) => (b.ip === main) - (a.ip === main));
}

// No 0/o/1/l/i, so the address can be typed by hand if the camera won't scan.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newCode = () => Array.from(crypto.randomBytes(12), (b) => LETTERS[b % LETTERS.length]).join('');

function touch() {
  if (!drop) return;
  clearTimeout(drop.timer);
  drop.endsAt = Date.now() + IDLE_MS;
  drop.timer = setTimeout(() => { if (drop && drop.busy) touch(); else stop('It closed by itself after 30 minutes without a transfer.'); }, IDLE_MS);
  drop.timer.unref();
}

function view() {
  if (!drop) return { on: false, lastStop };
  return {
    on: true, url: drop.url, ip: drop.ip, addresses: drop.addresses, folder: drop.folder, endsAt: drop.endsAt, seen: drop.seen,
    files: [...drop.files.values()].map(({ id, name, size, taken }) => ({ id, name, size, taken })),
    received: drop.received, incoming: [...drop.incoming.values()].map(({ name, size, got }) => ({ name, size, got })),
  };
}

async function start({ ip, folder, work }) {
  if (drop) await stop(null);
  const list = await addresses();
  if (!list.length) throw new Error('This PC is not connected to a network, so a phone cannot reach it.');
  const chosen = list.find((a) => a.ip === ip) || list[0];
  const session = {
    ip: chosen.ip, addresses: list, code: newCode(), folder, work: path.join(work, 'drop-' + crypto.randomBytes(4).toString('hex')),
    files: new Map(), received: [], incoming: new Map(), wrong: 0, busy: 0, seen: false, timer: null, endsAt: 0,
  };
  const server = http.createServer((req, res) => {
    handle(session, req, res).catch((err) => {
      if (!res.headersSent) reply(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong on the PC.' });
      else res.destroy();
    });
  });
  server.requestTimeout = 0; // big videos over Wi-Fi can take longer than Node's 5 minute default
  const listen = (port) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, chosen.ip, () => { server.removeListener('error', reject); resolve(); });
  });
  try { await listen(PORT); } catch (err) { if (err.code !== 'EADDRINUSE') throw err; await listen(0); }
  server.on('error', (err) => console.error('[drop]', err.message));
  session.server = server;
  session.host = `${chosen.ip}:${server.address().port}`;
  session.url = `http://${session.host}/${session.code}/`;
  drop = session;
  lastStop = null;
  touch();
  return view();
}

async function stop(reason) {
  const old = drop;
  if (!old) return;
  drop = null;
  lastStop = reason || null;
  clearTimeout(old.timer);
  old.server.close();
  old.server.closeAllConnections();
  await fs.promises.rm(old.work, { recursive: true, force: true }).catch(() => {});
}

/** Put a file on offer for the phone. `req` is the raw upload from the Hub page. */
async function offer(req, name) {
  const session = drop;
  if (!session) throw new Error('Phone Drop is off. Start it first.');
  const id = crypto.randomBytes(6).toString('hex');
  const file = path.join(session.work, id);
  await fs.promises.mkdir(session.work, { recursive: true });
  try { await pipeline(req, fs.createWriteStream(file)); } catch (err) { await fs.promises.rm(file, { force: true }); throw err; }
  const { size } = await fs.promises.stat(file);
  if (drop !== session) { await fs.promises.rm(session.work, { recursive: true, force: true }); throw new Error('Phone Drop was switched off.'); }
  session.files.set(id, { id, name: safeName(name), size, file, taken: false });
  touch();
  return view();
}

async function withdraw(id) {
  const f = drop && drop.files.get(id);
  if (f) { drop.files.delete(id); await fs.promises.rm(f.file, { force: true }).catch(() => {}); }
  return view();
}

/* ---------- what the phone talks to ---------- */

const fail = (status, message) => Object.assign(new Error(message), { status });

function reply(res, status, body, headers = {}) {
  const text = typeof body === 'string';
  res.writeHead(status, {
    'content-type': text ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...headers,
  });
  res.end(text ? body : JSON.stringify(body));
}

async function handle(s, req, res) {
  if (req.headers.host !== s.host) throw fail(403, 'Forbidden');
  if (req.headers.origin && req.headers.origin !== 'http://' + s.host) throw fail(403, 'Forbidden');
  const url = new URL(req.url, 'http://' + s.host);
  const [, code, action = '', id = ''] = url.pathname.split('/');
  if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (code !== s.code) {
    if (++s.wrong >= MAX_WRONG && drop === s) stop('It closed because something on your network kept trying wrong addresses.');
    throw fail(404, 'Not found');
  }
  s.seen = true;

  if (req.method === 'GET' && !action) {
    reply(res, 200, await fs.promises.readFile(PAGE, 'utf8'), {
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    return;
  }
  if (req.method === 'GET' && action === 'list') {
    reply(res, 200, { pc: os.hostname(), files: [...s.files.values()].map(({ id: fid, name, size }) => ({ id: fid, name, size })) });
    return;
  }
  if (req.method === 'GET' && action === 'file') {
    const f = s.files.get(id);
    if (!f) throw fail(404, 'That file is no longer offered.');
    res.writeHead(200, {
      'content-type': 'application/octet-stream', 'content-length': f.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-disposition': `attachment; filename="${f.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`,
    });
    s.busy++;
    try { await pipeline(fs.createReadStream(f.file), res); f.taken = true; } finally { s.busy--; touch(); }
    return;
  }
  if (req.method === 'POST' && action === 'send') { await receive(s, req, res, url.searchParams.get('name')); return; }
  throw fail(404, 'Not found');
}

async function receive(s, req, res, rawName) {
  const name = safeName(rawName || 'file');
  const size = Number(req.headers['content-length']) || 0;
  await fs.promises.mkdir(s.folder, { recursive: true });
  const disk = await fs.promises.statfs(s.folder).catch(() => null);
  if (disk && size + KEEP_FREE > disk.bavail * disk.bsize) throw fail(507, 'There is not enough free space on the PC.');

  const entry = { name, size, got: 0 };
  const key = crypto.randomBytes(6).toString('hex');
  const part = path.join(s.folder, `${key}.part`); // gets its real name only once it has fully arrived
  s.incoming.set(key, entry);
  s.busy++;
  req.on('data', (c) => { entry.got += c.length; });
  try {
    await pipeline(req, fs.createWriteStream(part));
    if (size && entry.got !== size) throw fail(400, 'The file did not arrive completely.');
    const target = uniquePath(s.folder, name);
    await fs.promises.rename(part, target);
    s.received.unshift({ name: path.basename(target), size: entry.got, at: Date.now() });
    s.received.length = Math.min(s.received.length, 200);
    reply(res, 200, { ok: true, name: path.basename(target) });
  } catch (err) {
    await fs.promises.rm(part, { force: true }).catch(() => {});
    throw err;
  } finally {
    s.incoming.delete(key);
    s.busy--;
    touch();
  }
}

module.exports = { start, stop, view, offer, withdraw };
