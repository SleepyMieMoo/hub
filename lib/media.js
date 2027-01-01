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
  return cleaned.slice(0, 180) || 'file';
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

module.exports = { probe, convert, safeName, uniquePath, AUDIO_FORMATS, VIDEO_FORMATS };
