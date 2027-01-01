// Link downloads through yt-dlp.
'use strict';
const fs = require('fs');
const path = require('path');
const jobs = require('./jobs');
const tools = require('./tools');

const AUDIO = ['mp3', 'm4a', 'opus', 'wav', 'flac'];
const HEIGHTS = ['best', '2160', '1440', '1080', '720', '480', '360'];

function cleanUrl(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { throw new Error('That does not look like a link. Paste the full address, starting with https://'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https links are supported.');
  return url.href;
}

function lastError(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const err = lines.reverse().find((l) => /^ERROR:/i.test(l));
  return (err || lines[0] || '').replace(/^ERROR:\s*/i, '').replace(/^\[[^\]]+\]\s*[^:]{0,40}:\s*/, '') || null;
}

async function need() {
  const yt = await tools.locate('yt-dlp');
  if (!yt.ok) throw new Error('yt-dlp is not installed yet. Open Setup to add it.');
  return yt;
}

/** Look a link up without downloading anything. */
async function info(rawUrl) {
  const yt = await need();
  const url = cleanUrl(rawUrl);
  const { error, stdout, stderr } = await tools.exec(yt.path,
    ['-J', '--no-playlist', '--no-warnings', '--skip-download', '--encoding', 'utf-8', '--', url],
    { timeout: 60000, maxBuffer: 96 * 1024 * 1024, encoding: 'utf8' });
  let data = null;
  try { data = JSON.parse(stdout); } catch { /* handled below */ }
  if (!data) {
    if (error && error.killed) throw new Error('Looking that link up took too long. Try again.');
    throw new Error(lastError(stderr) || 'Could not read that link.');
  }
  const first = data._type === 'playlist' && Array.isArray(data.entries) ? data.entries.find(Boolean) : null;
  const v = first || data;
  const heights = [...new Set((v.formats || []).filter((f) => f.vcodec && f.vcodec !== 'none' && f.height).map((f) => f.height))].sort((a, b) => b - a);
  return {
    url,
    title: v.title || data.title || 'Untitled',
    by: v.uploader || v.channel || v.creator || '',
    duration: Number.isFinite(v.duration) ? v.duration : null,
    thumbnail: typeof v.thumbnail === 'string' && /^https?:\/\//.test(v.thumbnail) ? v.thumbnail : null,
    site: v.extractor_key || v.extractor || '',
    live: !!v.is_live,
    heights,
    playlistCount: data._type === 'playlist' ? (data.playlist_count || (data.entries || []).length || null) : null,
  };
}

const fmtSpeed = (n) => (n > 0 ? (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB/s' : Math.round(n / 1024) + ' KB/s') : '');
const fmtEta = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} left` : '');

/** Start a download. Returns the job right away. */
async function download(raw, outDir) {
  const yt = await need();
  const ff = await tools.locate('ffmpeg');
  if (!ff.ok) throw new Error('ffmpeg is needed to finish downloads (merging and converting). Open Setup to add it.');
  const url = cleanUrl(raw.url);
  const kind = raw.kind === 'video' ? 'video' : 'audio';
  const audioFormat = AUDIO.includes(raw.audioFormat) ? raw.audioFormat : 'mp3';
  const quality = HEIGHTS.includes(String(raw.quality)) ? String(raw.quality) : '1080';
  const playlist = !!raw.playlist;

  await fs.promises.mkdir(outDir, { recursive: true });
  const args = [
    '--no-warnings', '--newline', '--color', 'never', '--encoding', 'utf-8', '--progress',
    '--progress-template', 'download:HUBP|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.playlist_index)s|%(info.n_entries)s',
    '--progress-template', 'postprocess:HUBX|%(progress.postprocessor)s|%(progress.status)s',
    '--print', 'after_move:HUBF|%(filepath)s',
    '--ffmpeg-location', path.dirname(ff.path),
    '-P', outDir, '-o', '%(title).150B.%(ext)s', '--windows-filenames', '--no-mtime',
    playlist ? '--yes-playlist' : '--no-playlist',
  ];
  if (kind === 'audio') {
    args.push('-f', 'ba/b', '-x', '--audio-format', audioFormat, '--audio-quality', '0', '--embed-metadata');
  } else {
    const res = quality === 'best' ? 'res' : 'res:' + quality;
    args.push('-f', 'bv*+ba/b', '-S', `${res},fps,vcodec:h264,acodec:m4a`, '--merge-output-format', 'mp4', '--remux-video', 'mp4', '--embed-metadata');
  }
  args.push('--', url);

  const label = kind === 'audio' ? audioFormat.toUpperCase() : 'MP4' + (quality === 'best' ? '' : ` ${quality}p`);
  const job = jobs.create('grab', `${raw.title || url} → ${label}`);
  job.message = 'Getting ready…';
  let lastBytes = 0;
  let part = 1;
  const errors = [];

  const num = (s) => (s && s !== 'NA' && Number.isFinite(Number(s)) ? Number(s) : 0);
  const addOutput = (file) => {
    if (!file || job.outputs.some((o) => o.path === file)) return;
    try {
      const stat = fs.statSync(file);
      if (stat.isFile()) job.outputs.push({ path: file, name: path.basename(file), size: stat.size });
    } catch { /* yt-dlp printed a path we cannot see; picked up by the folder scan below */ }
  };

  jobs.run(job, yt.path, args, {
    env: { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    onLine(line) {
      if (line.startsWith('HUBP|')) {
        const [, got, total, est, speed, eta, index, count] = line.split('|');
        const bytes = num(got);
        if (bytes < lastBytes) part++;
        lastBytes = bytes;
        const all = num(total) || num(est);
        job.progress = all ? Math.min(0.999, bytes / all) : null;
        const where = num(count) > 1 ? `Item ${num(index)} of ${num(count)} · ` : '';
        const bits = [all ? Math.round((bytes / all) * 100) + '%' : (bytes / 1048576).toFixed(1) + ' MB', fmtSpeed(num(speed)), fmtEta(num(eta))].filter(Boolean);
        job.message = `${where}Downloading${part > 1 ? ' (part ' + part + ')' : ''}… ${bits.join(' · ')}`;
      } else if (line.startsWith('HUBX|')) {
        job.progress = null;
        job.message = 'Finishing up…';
        lastBytes = 0;
        part = 1;
      } else if (line.startsWith('HUBF|')) {
        addOutput(line.slice(5).trim());
      } else {
        if (/^ERROR:/i.test(line.trim())) errors.push(line.trim());
        jobs.note(job, line);
      }
    },
  }).then(async (code) => {
    if (job.state !== 'running') return;
    if (code === 0 && !job.outputs.length) {
      // Fall back to "whatever appeared in the folder since we started".
      for (const name of await fs.promises.readdir(outDir)) {
        const file = path.join(outDir, name);
        try { if (fs.statSync(file).mtimeMs >= job.startedAt - 2000 && !/\.(part|ytdl|tmp)$/i.test(name)) addOutput(file); } catch { /* ignore */ }
      }
    }
    if (job.outputs.length) {
      const n = job.outputs.length;
      jobs.done(job, (n === 1 ? 'Saved ' + job.outputs[0].name : `Saved ${n} files`) + (code !== 0 ? ' (some items failed)' : ''));
    } else {
      jobs.fail(job, lastError(errors.join('\n')) || `yt-dlp stopped with code ${code}`);
    }
  }).catch((err) => jobs.fail(job, err));

  return job;
}

/** Self-update yt-dlp (sites change often, so this is the usual fix when downloads fail). */
async function update() {
  const yt = await need();
  const job = jobs.create('update', 'Update yt-dlp');
  job.message = 'Checking for a newer yt-dlp…';
  jobs.run(job, yt.path, ['-U'], { onLine: (line) => { jobs.note(job, line); if (line.trim()) job.message = line.trim().slice(0, 160); } })
    .then((code) => {
      tools.forget();
      if (job.state !== 'running') return;
      if (code === 0) jobs.done(job, job.log[job.log.length - 1] || 'yt-dlp is up to date');
      else jobs.fail(job, lastError(job.log.join('\n')) || 'Update failed');
    }).catch((err) => jobs.fail(job, err));
  return job;
}

module.exports = { info, download, update, cleanUrl };
