// Finds the helper programs (ffmpeg, yt-dlp) and installs the optional pieces
// into this folder when you ask for them from the Setup page.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin');
const VENDOR = path.join(ROOT, 'public', 'vendor');
const DATA = path.join(ROOT, 'public', 'data');
const WIN = process.platform === 'win32';
const EXE = WIN ? '.exe' : '';

/** Everything Setup can install: where it comes from and roughly how big it is. */
const CATALOG = {
  ytdlp: {
    name: 'yt-dlp', purpose: 'Downloads video and audio from links', size: '≈ 18 MB',
    source: 'github.com/yt-dlp/yt-dlp (official release, checksum verified)',
  },
  ffmpeg: {
    name: 'ffmpeg', purpose: 'Converts video and audio', size: '≈ 100 MB download',
    source: 'gyan.dev release build, linked from ffmpeg.org (checksum verified)',
  },
  pdf: {
    name: 'PDF engine', purpose: 'Merge, split, rotate and render PDFs in the browser', size: '≈ 2 MB',
    source: 'cdn.jsdelivr.net (pdf-lib 1.17.1 and pdf.js 4.10.38)',
  },
  bg: {
    name: 'Background remover', purpose: 'Cuts the background out of pictures, on this PC', size: '≈ 60 MB',
    source: 'huggingface.co (RMBG-1.4 model, free for personal non-commercial use) and cdn.jsdelivr.net (onnxruntime-web 1.20.1)',
  },
  emoji: {
    name: 'Emoji data', purpose: 'Names and search words for every emoji', size: '≈ 1 MB',
    source: 'cdn.jsdelivr.net (emojibase-data 16)',
  },
};

const URLS = {
  ytdlp: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
  ytdlpSums: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS',
  ffmpeg: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
  pdfLib: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  pdfJs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
  pdfWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
  emoji: 'https://cdn.jsdelivr.net/npm/emojibase-data@16/en/compact.json',
  bgModel: 'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx',
  ort: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/',
};

/* ---------- locating programs ---------- */

function exec(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024, ...opts },
      (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

async function onPath(name) {
  const { error, stdout } = await exec(WIN ? 'where' : 'which', [name]);
  if (error) return null;
  const first = stdout.split(/\r?\n/).map((s) => s.trim()).find((s) => s && (!WIN || /\.exe$/i.test(s)));
  return first || null;
}

const ORT_FILES = ['ort.wasm.min.js', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs'];
const BG_FILES = [...ORT_FILES, 'model.onnx'];
const cache = new Map();
function forget() { cache.clear(); }

/** -> { ok, path, version, bundled } for 'ffmpeg' | 'ffprobe' | 'yt-dlp' */
function locate(name) {
  // Share one check between callers, but never remember a failure: right after
  // sign-in these programs can be slow to start, and the next look may succeed.
  if (!cache.has(name)) {
    const check = probe(name).then((info) => {
      if (!info.ok && cache.get(name) === check) cache.delete(name);
      return info;
    });
    cache.set(name, check);
  }
  return cache.get(name);
}

async function probe(name) {
  const local = path.join(BIN, name + EXE);
  const file = fs.existsSync(local) ? local : await onPath(name);
  let info = { ok: false, path: null, version: null, bundled: false };
  if (file) {
    const { error, stdout } = await exec(file, [name === 'yt-dlp' ? '--version' : '-version'], { timeout: 60000 });
    if (!error) {
      const line = stdout.split(/\r?\n/)[0].trim();
      const m = /version\s+(\S+)/.exec(line);
      info = { ok: true, path: file, version: m ? m[1] : line, bundled: file === local };
    }
  }
  return info;
}

async function status() {
  const [ffmpeg, ytdlp] = await Promise.all([locate('ffmpeg'), locate('yt-dlp')]);
  const pdf = ['pdf-lib.min.js', 'pdf.min.mjs', 'pdf.worker.min.mjs'].every((f) => fs.existsSync(path.join(VENDOR, f)));
  const emoji = fs.existsSync(path.join(DATA, 'emoji.json'));
  const bg = BG_FILES.every((f) => fs.existsSync(path.join(VENDOR, 'bg', f)));
  return {
    ffmpeg, ytdlp,
    pdf: { ok: pdf, path: pdf ? VENDOR : null },
    emoji: { ok: emoji, path: emoji ? path.join(DATA, 'emoji.json') : null },
    bg: { ok: bg, path: bg ? path.join(VENDOR, 'bg') : null },
  };
}

/* ---------- downloading ---------- */

async function download(url, dest, job, label) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'hub-local-tools' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${label}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let seen = 0;
  const hash = crypto.createHash('sha256');
  const part = dest + '.part';
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const body = Readable.fromWeb(res.body);
  body.on('data', (chunk) => {
    seen += chunk.length;
    hash.update(chunk);
    if (job) {
      job.progress = total ? seen / total : null;
      job.message = `Downloading ${label}… ${(seen / 1048576).toFixed(1)} MB` + (total ? ` of ${(total / 1048576).toFixed(1)} MB` : '');
    }
  });
  try {
    await pipeline(body, fs.createWriteStream(part));
  } catch (err) {
    await fs.promises.rm(part, { force: true });
    throw err;
  }
  return { part, sha256: hash.digest('hex'), size: seen, commit: () => fs.promises.rename(part, dest) };
}

async function fetchText(url) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'hub-local-tools' } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  return res.text();
}

function cancelled(job) { if (job && job.state !== 'running') throw new Error('Cancelled'); }

async function installYtdlp(job) {
  if (!WIN) throw new Error('Automatic install is only set up for Windows. Install yt-dlp with your package manager.');
  const dest = path.join(BIN, 'yt-dlp.exe');
  const file = await download(URLS.ytdlp, dest, job, 'yt-dlp');
  cancelled(job);
  job.message = 'Checking the download…';
  const sums = await fetchText(URLS.ytdlpSums);
  const line = sums.split(/\r?\n/).find((l) => /\syt-dlp\.exe$/.test(l.trim()));
  if (!line || line.trim().split(/\s+/)[0].toLowerCase() !== file.sha256) {
    await fs.promises.rm(file.part, { force: true });
    throw new Error('yt-dlp checksum did not match the official one — nothing was installed.');
  }
  await fs.promises.rm(dest, { force: true });
  await file.commit();
}

async function findFiles(dir, names, found = {}) {
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await findFiles(full, names, found);
    else if (names.includes(entry.name.toLowerCase())) found[entry.name.toLowerCase()] = full;
  }
  return found;
}

async function installFfmpeg(job) {
  if (!WIN) throw new Error('Automatic install is only set up for Windows. Install ffmpeg with your package manager.');
  const work = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'hub-ffmpeg-'));
  try {
    const zip = path.join(work, 'ffmpeg.zip');
    // gyan.dev itself can be very slow, so try the publisher's GitHub mirror of the
    // same release first. Either way the file must match gyan.dev's published checksum.
    let file = null;
    try {
      const version = (await fetchText('https://www.gyan.dev/ffmpeg/builds/release-version')).trim();
      if (/^[\w.-]{1,20}$/.test(version)) {
        file = await download(`https://github.com/GyanD/codexffmpeg/releases/download/${version}/ffmpeg-${version}-essentials_build.zip`, zip, job, 'ffmpeg');
      }
    } catch { file = null; }
    cancelled(job);
    if (!file) file = await download(URLS.ffmpeg, zip, job, 'ffmpeg');
    cancelled(job);
    job.progress = null;
    job.message = 'Checking the download…';
    const expected = (await fetchText(URLS.ffmpeg + '.sha256')).trim().split(/\s+/)[0].toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expected) || expected !== file.sha256) {
      throw new Error('ffmpeg checksum did not match the published one — nothing was installed.');
    }
    await file.commit();
    job.message = 'Unpacking ffmpeg…';
    const out = path.join(work, 'x');
    await fs.promises.mkdir(out);
    // Windows ships bsdtar, which reads zip files.
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const res = await exec(tar, ['-xf', zip, '-C', out], { timeout: 180000 });
    if (res.error) throw new Error('Could not unpack ffmpeg: ' + (res.stderr.trim() || res.error.message));
    const found = await findFiles(out, ['ffmpeg.exe', 'ffprobe.exe']);
    if (!found['ffmpeg.exe']) throw new Error('The ffmpeg download did not contain ffmpeg.exe.');
    await fs.promises.mkdir(BIN, { recursive: true });
    for (const name of Object.keys(found)) await fs.promises.copyFile(found[name], path.join(BIN, name));
  } finally {
    await fs.promises.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

async function installPdf(job) {
  const items = [[URLS.pdfLib, 'pdf-lib.min.js'], [URLS.pdfJs, 'pdf.min.mjs'], [URLS.pdfWorker, 'pdf.worker.min.mjs']];
  for (const [url, name] of items) {
    const file = await download(url, path.join(VENDOR, name), job, name);
    cancelled(job);
    await file.commit();
  }
}

const EMOJI_GROUPS = { 0: 'Smileys', 1: 'People', 3: 'Animals & nature', 4: 'Food & drink', 5: 'Travel & places', 6: 'Activities', 7: 'Objects', 8: 'Symbols', 9: 'Flags' };

/** Shrink emojibase's compact list to just what the Emoji page uses. */
function shapeEmoji(list) {
  const order = Object.keys(EMOJI_GROUPS).map(Number);
  const emoji = [];
  for (const it of list) {
    const g = order.indexOf(it.group);
    if (g === -1 || !it.unicode) continue; // skips the "component" group (bare skin tones, hair)
    const row = { e: it.unicode, n: it.label || it.annotation || '', g };
    const words = [...(it.tags || [])];
    if (it.emoticon) words.push(...[].concat(it.emoticon));
    if (words.length) row.k = words.join(' ');
    if (Array.isArray(it.skins)) {
      const tones = [];
      for (const skin of it.skins) {
        // The tone is read from the code points: one kind of skin-tone modifier (1F3FB–1F3FF) only.
        const mods = [...new Set(String(skin.hexcode || '').split('-').filter((h) => /^1F3F[B-F]$/i.test(h)).map((h) => h.toUpperCase()))];
        if (mods.length === 1 && skin.unicode) tones['BCDEF'.indexOf(mods[0][4])] = skin.unicode;
      }
      if (tones.filter(Boolean).length === 5) row.s = tones;
    }
    emoji.push(row);
  }
  if (emoji.length < 1000) throw new Error('The emoji data was not in the expected format.');
  return { groups: order.map((k) => EMOJI_GROUPS[k]), emoji };
}

async function installEmoji(job) {
  job.message = 'Downloading emoji data…';
  const list = JSON.parse(await fetchText(URLS.emoji));
  cancelled(job);
  await fs.promises.mkdir(DATA, { recursive: true });
  await fs.promises.writeFile(path.join(DATA, 'emoji.json'), JSON.stringify(shapeEmoji(list)));
}

async function installBg(job) {
  const dir = path.join(VENDOR, 'bg');
  for (const name of ORT_FILES) {
    const file = await download(URLS.ort + name, path.join(dir, name), job, name);
    cancelled(job);
    await file.commit();
  }
  const model = await download(URLS.bgModel, path.join(dir, 'model.onnx'), job, 'the model');
  cancelled(job);
  if (model.size < 10 * 1024 * 1024) { await fs.promises.rm(model.part, { force: true }); throw new Error('The model download was incomplete.'); }
  await model.commit();
}

const INSTALLERS = { ytdlp: installYtdlp, ffmpeg: installFfmpeg, pdf: installPdf, emoji: installEmoji, bg: installBg };

async function install(what, job) {
  if (!INSTALLERS[what]) throw new Error('Unknown component: ' + what);
  await INSTALLERS[what](job);
  forget();
}

module.exports = { ROOT, BIN, WIN, CATALOG, locate, status, install, forget, exec, shapeEmoji };
