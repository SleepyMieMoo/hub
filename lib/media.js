// Audio / video conversion through ffmpeg.
'use strict';
const fs = require('fs');
const path = require('path');
const jobs = require('./jobs');
const tools = require('./tools');

const AUDIO_FORMATS = {
  mp3: (o) => ['-c:a', 'libmp3lame', '-b:a', o.bitrate + 'k'],
  m4a: (o) => ['-c:a', 'aac', '-b:a', o.bitrate + 'k', '-movflags', '+faststart'],
  ogg: (o) => ['-c:a', 'libvorbis', '-b:a', o.bitrate + 'k'],
  opus: (o) => ['-c:a', 'libopus', '-b:a', Math.min(o.bitrate, 256) + 'k'],
  wav: () => ['-c:a', 'pcm_s16le'],
  flac: () => ['-c:a', 'flac'],
};
const VIDEO_FORMATS = ['mp4', 'webm', 'gif'];
const CRF = { high: 19, balanced: 23, small: 28 };

/** A file name that is safe on Windows and never empty. */
function safeName(name) {
  const cleaned = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  // Windows refuses a few old device names (CON, NUL, COM1…) whatever the extension.
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? '_' + cleaned : cleaned;
  if (safe.length <= 180) return safe || 'file';
  const ext = path.extname(safe).slice(0, 12);
  return safe.slice(0, 180 - ext.length) + ext;
}

/** dir/name.ext, or dir/name (2).ext … if that already exists. */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let i = 2; fs.existsSync(candidate); i++) candidate = path.join(dir, `${base} (${i})${ext}`);
  return candidate;
}

function toSeconds(hms) {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(hms || '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** Read duration and stream info by letting ffmpeg describe the file. */
async function probe(file) {
  const ff = await tools.locate('ffmpeg');
  if (!ff.ok) return null;
  const { stderr } = await tools.exec(ff.path, ['-hide_banner', '-nostdin', '-i', file], { timeout: 30000 });
  const info = { duration: null, video: null, audio: null };
  const dur = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(stderr);
  if (dur) info.duration = toSeconds(dur[1]);
  for (const line of stderr.split(/\r?\n/)) {
    const m = /Stream #\d+:\d+.*?: (Video|Audio): ([^\s,]+)(.*)$/.exec(line);
    if (!m) continue;
    if (m[1] === 'Video' && !info.video && !/attached pic/.test(line)) {
      const size = /,\s*(\d{2,5})x(\d{2,5})/.exec(m[3]);
      const fps = /([\d.]+)\s*fps/.exec(m[3]);
      info.video = { codec: m[2], width: size ? Number(size[1]) : null, height: size ? Number(size[2]) : null, fps: fps ? Number(fps[1]) : null };
    } else if (m[1] === 'Audio' && !info.audio) {
      info.audio = { codec: m[2] };
    }
  }
  if (!info.video && !info.audio) return null;
  return info;
}

function buildArgs(input, output, opts, info) {
  const { format } = opts;
  const args = ['-hide_banner', '-nostdin', '-y'];
  if (opts.start > 0) args.push('-ss', String(opts.start));
  if (opts.length > 0) args.push('-t', String(opts.length));
  args.push('-i', input);

  if (AUDIO_FORMATS[format]) {
    if (!info.audio) throw new Error('This file has no audio track to extract.');
    args.push('-vn', '-map', '0:a:0', '-map_metadata', '0', ...AUDIO_FORMATS[format](opts));
  } else if (format === 'gif') {
    if (!info.video) throw new Error('This file has no video to turn into a GIF.');
    const fps = Math.max(1, Math.min(30, opts.fps || 12));
    const width = Math.max(64, Math.min(1920, opts.width || 480));
    args.push('-an', '-vf',
      `fps=${fps},scale='min(${width},iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5`,
      '-loop', '0');
  } else if (format === 'mp4' || format === 'webm') {
    if (!info.video) throw new Error('This file has no video track. Pick an audio format instead.');
    if (opts.quality === 'copy') {
      args.push('-c', 'copy');
    } else {
      const crf = CRF[opts.quality] || CRF.balanced;
      if (opts.height > 0) args.push('-vf', `scale=-2:'min(${opts.height},ih)'`);
      if (format === 'mp4') {
        args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
        if (!opts.mute) args.push('-c:a', 'aac', '-b:a', '160k');
      } else {
        args.push('-c:v', 'libvpx-vp9', '-crf', String(crf + 9), '-b:v', '0', '-row-mt', '1', '-cpu-used', '4');
        if (!opts.mute) args.push('-c:a', 'libopus', '-b:a', '128k');
      }
    }
    if (opts.mute) args.push('-an');
    if (format === 'mp4' && opts.quality === 'copy') args.push('-movflags', '+faststart');
  } else {
    throw new Error('Unknown format: ' + format);
  }
  args.push('-progress', 'pipe:1', '-nostats', output);
  return args;
}

function cleanOptions(raw) {
  const num = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.max(lo, Math.min(hi, Number(v))) : fallback);
  const format = String(raw.format || 'mp3').toLowerCase();
  if (!AUDIO_FORMATS[format] && !VIDEO_FORMATS.includes(format)) throw new Error('Unknown format: ' + format);
  const start = num(raw.start, 0, 360000, 0);
  const end = num(raw.end, 0, 360000, 0);
  if (end && end <= start) throw new Error('The end time has to be after the start time.');
  return {
    format,
    bitrate: [96, 128, 192, 256, 320].includes(Number(raw.bitrate)) ? Number(raw.bitrate) : 192,
    quality: ['high', 'balanced', 'small', 'copy'].includes(raw.quality) ? raw.quality : 'balanced',
    height: [0, 2160, 1440, 1080, 720, 480, 360].includes(Number(raw.height)) ? Number(raw.height) : 0,
    fps: num(raw.fps, 1, 30, 12),
    width: num(raw.width, 64, 1920, 480),
    mute: !!raw.mute,
    start,
    length: end ? end - start : 0,
  };
}

/**
 * Start a conversion. Returns the job right away; the work continues in the background.
 * upload: { path, name }  outDir: where the result is written
 */
async function convert(upload, rawOptions, outDir) {
  const ff = await tools.locate('ffmpeg');
  if (!ff.ok) throw new Error('ffmpeg is not installed yet. Open Setup to add it.');
  const opts = cleanOptions(rawOptions);
  const info = upload.info || (await probe(upload.path));
  if (!info) throw new Error('ffmpeg could not read that file. Is it really audio or video?');

  await fs.promises.mkdir(outDir, { recursive: true });
  const base = safeName(path.basename(upload.name, path.extname(upload.name)));
  const output = uniquePath(outDir, `${base}.${opts.format}`);
  const args = buildArgs(upload.path, output, opts, info);

  const total = opts.length || (info.duration ? Math.max(0, info.duration - opts.start) : 0);
  const job = jobs.create('convert', `${upload.name} → ${opts.format.toUpperCase()}`);
  job.message = 'Converting…';

  jobs.run(job, ff.path, args, {
    onLine(line, stream) {
      if (stream === 'out') {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && total > 0) {
          job.progress = Math.min(0.999, Number(m[1]) / 1e6 / total);
          job.message = `Converting… ${Math.round(job.progress * 100)}%`;
        }
      } else {
        jobs.note(job, line);
      }
    },
  }).then(async (code) => {
    if (job.state !== 'running') { await fs.promises.rm(output, { force: true }); return; }
    if (code !== 0) {
      await fs.promises.rm(output, { force: true });
      const why = job.log.filter((l) => !/^\s*(frame|size|video:|Press|Stream|Output|Input|Metadata|encoder|Duration)/i.test(l)).slice(-2).join(' ');
      jobs.fail(job, why || `ffmpeg stopped with code ${code}`);
      return;
    }
    const stat = await fs.promises.stat(output);
    job.outputs.push({ path: output, name: path.basename(output), size: stat.size });
    jobs.done(job, 'Saved ' + path.basename(output));
  }).catch((err) => jobs.fail(job, err));

  return job;
}

/* ---------- compress to a size ---------- */

const AUDIO_STEPS = [320, 256, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32];
const SIDES = [2160, 1440, 1080, 720, 540, 480, 360, 240];

/** Work out bitrates and picture size that land a clip just under `bytes`. */
function planVideo(bytes, seconds, info) {
  const total = bytes * 8 / seconds / 1000 * 0.97; // kbps, leaving a little for the file's own bookkeeping
  const audio = !info.audio ? 0 : total >= 1500 ? 128 : total >= 600 ? 96 : total >= 250 ? 64 : 40;
  const video = Math.floor(total - audio);
  if (video < 50) return null;
  const { width = 1280, height = 720 } = info.video;
  const short = Math.min(width || 1280, height || 720), long = Math.max(width || 1280, height || 720);
  let fps = Math.min(info.video.fps || 30, 60);
  if (fps > 31 && video < 3000) fps = 30;
  // Too few bits per pixel turns to mush, so shrink the picture until there are enough.
  const enough = (side) => video * 1000 / (side * side * (long / short) * fps) >= 0.045;
  let side = short;
  if (!enough(short)) side = SIDES.find((s) => s < short && enough(s)) || Math.min(short, 240);
  return { video: Math.min(video, 40000), audio, fps, side, resized: side < short, slowed: fps < (info.video.fps || 30) - 1 };
}

/** Make a video or sound file fit under a size. Returns the job right away. */
async function compress(upload, raw, outDir) {
  const ff = await tools.locate('ffmpeg');
  if (!ff.ok) throw new Error('ffmpeg is not installed yet. Open Setup to add it.');
  const mb = Number(raw.targetMB);
  if (!(mb >= 0.1 && mb <= 20000)) throw new Error('Type a size between 0.1 and 20000 MB.');
  const limit = mb * 1e6;
  const info = upload.info || (await probe(upload.path));
  if (!info || !info.duration) throw new Error('ffmpeg could not read that file. Is it really audio or video?');
  const start = Math.max(0, Number(raw.start) || 0), end = Number(raw.end) || 0;
  if (end && end <= start) throw new Error('The end time has to be after the start time.');
  if (start >= info.duration) throw new Error('The start time is past the end of this file.');
  const seconds = Math.min(end || Infinity, info.duration) - start;
  const trimmed = start > 0 || seconds < info.duration - 0.05;
  if (!trimmed && upload.size <= limit) throw new Error(`This file is already under ${mb} MB.`);

  const plan = info.video ? planVideo(limit, seconds, info) : null;
  const room = limit * 8 / seconds / 1000 * 0.97;
  const audioRate = info.video ? 0 : AUDIO_STEPS.find((k) => k <= room);
  if (info.video ? !plan : !audioRate) {
    const least = info.video ? (50 + (info.audio ? 40 : 0)) : 32;
    const need = least * 1000 * seconds / 8 / 0.97 / 1e6;
    throw new Error(`That is too long to fit in ${mb} MB. It needs at least ${need < 10 ? (Math.ceil(need * 10) / 10) : Math.ceil(need)} MB, or trim it shorter.`);
  }

  await fs.promises.mkdir(outDir, { recursive: true });
  const ext = info.video ? 'mp4' : 'mp3';
  const output = uniquePath(outDir, `${safeName(path.basename(upload.name, path.extname(upload.name)))} (under ${mb} MB).${ext}`);
  const job = jobs.create('compress', `${upload.name} → under ${mb} MB`);
  const logBase = path.join(path.dirname(upload.path), 'pass-' + job.id);
  const input = ['-hide_banner', '-nostdin', '-y', ...(start > 0 ? ['-ss', String(start)] : []), ...(trimmed ? ['-t', String(seconds)] : []), '-i', upload.path];
  const tail = ['-progress', 'pipe:1', '-nostats'];

  const step = async (args, from, to, label) => {
    const code = await jobs.run(job, ff.path, args, {
      onLine(line, stream) {
        const m = stream === 'out' && /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m) { job.progress = Math.min(0.999, from + (to - from) * Math.min(1, Number(m[1]) / 1e6 / seconds)); job.message = `${label} ${Math.round(job.progress * 100)}%`; }
        else if (stream !== 'out') jobs.note(job, line);
      },
    });
    if (job.state !== 'running') return false;
    if (code !== 0) throw new Error(job.log.filter((l) => /error|invalid|fail|not /i.test(l)).slice(-2).join(' ') || `ffmpeg stopped with code ${code}`);
    return true;
  };

  (async () => {
    if (!info.video) {
      const args = [...input, '-vn', '-map', '0:a:0', '-map_metadata', '0', '-c:a', 'libmp3lame', '-b:a', audioRate + 'k', ...(audioRate <= 64 ? ['-ac', '1'] : []), ...tail, output];
      if (!(await step(args, 0, 1, 'Compressing…'))) return;
    } else {
      const s = plan.side;
      const scale = plan.resized ? `scale='if(gt(iw,ih),-2,${s})':'if(gt(iw,ih),${s},-2)'` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
      const picture = ['-map', '0:v:0', '-vf', (plan.slowed ? `fps=${plan.fps},` : '') + scale, '-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'];
      const sound = info.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', plan.audio + 'k', ...(plan.audio <= 64 ? ['-ac', '1'] : [])] : ['-an'];
      let rate = plan.video;
      // First look through the clip, then encode it knowing where the detail is.
      if (!(await step([...input, ...picture, '-b:v', rate + 'k', '-pass', '1', '-passlogfile', logBase, '-an', '-f', 'null', ...tail, tools.WIN ? 'NUL' : '/dev/null'], 0, 0.35, 'Studying the video…'))) return;
      for (let attempt = 0; ; attempt++) {
        if (!(await step([...input, ...picture, '-b:v', rate + 'k', '-pass', '2', '-passlogfile', logBase, ...sound, '-movflags', '+faststart', ...tail, output], 0.35, 1, attempt ? 'Slightly too big, trying again…' : 'Compressing…'))) return;
        const { size } = await fs.promises.stat(output);
        if (size <= limit || attempt === 3) break;
        rate = Math.max(30, Math.floor(rate * (limit / size) * 0.96));
      }
    }
    const { size } = await fs.promises.stat(output);
    if (size > limit) throw new Error(`It could not be squeezed under ${mb} MB. Try a bigger size or trim it shorter.`);
    job.outputs.push({ path: output, name: path.basename(output), size });
    jobs.done(job, 'Saved ' + path.basename(output));
  })().catch((err) => jobs.fail(job, err)).finally(async () => {
    if (job.state !== 'done') {
      // A cancelled ffmpeg can hold the file for a moment.
      await fs.promises.rm(output, { force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    }
    for (const end of ['-0.log', '-0.log.mbtree', '-0.log.temp', '-0.log.mbtree.temp']) await fs.promises.rm(logBase + end, { force: true }).catch(() => {});
  });
  return job;
}

module.exports = { probe, convert, compress, planVideo, safeName, uniquePath, AUDIO_FORMATS, VIDEO_FORMATS };
