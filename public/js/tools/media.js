// Audio & Video converter — the files go to the local helper, ffmpeg does the work.
import { h, clear, api, toast, store, seg, dropzone, progressBar, watchJob, fmtBytes, fmtDur, parseTime } from '../ui.js';

const AUDIO = [['mp3', 'MP3'], ['m4a', 'M4A (AAC)'], ['wav', 'WAV'], ['ogg', 'OGG'], ['flac', 'FLAC'], ['opus', 'OPUS']];
const LOSSLESS = ['wav', 'flac'];
const DEFAULTS = { kind: 'audio', audioFormat: 'mp3', bitrate: 192, videoFormat: 'mp4', quality: 'balanced', height: 0, mute: false, fps: 12, width: 480 };

function select(options, value, onChange) {
  const el = h('select', { onchange: () => onChange(el.value) },
    options.map(([v, label]) => h('option', { value: String(v), text: label, selected: String(v) === String(value) })));
  return el;
}

export default {
  id: 'media',
  name: 'Audio & Video',
  icon: '🎬',
  group: 'Convert',
  desc: 'MP4 to MP3 and friends: convert, shrink, trim, make GIFs.',
  keywords: ['mp4', 'mp3', 'convert', 'audio', 'video', 'wav', 'gif', 'webm', 'm4a', 'ogg', 'flac', 'trim', 'cut', 'compress', 'extract audio', 'mov', 'mkv'],
  needs: ['ffmpeg'],

  mount(root, ctx) {
    const opts = { ...DEFAULTS, ...store.get('media.opts', {}) };
    const items = [];
    let queueBusy = false;

    const needNote = h('div', { class: 'note warn', hidden: true }, h('div', null,
      h('strong', { text: 'ffmpeg isn’t set up yet. ' }), 'It does the converting. Add it in ', h('a', { href: '#/setup', text: 'Setup' }), ' (one click).'));
    const list = h('div', { class: 'list' });
    const optionBox = h('div', { class: 'cols' });
    const startIn = h('input', { type: 'text', placeholder: 'start, e.g. 0:30', spellcheck: false });
    const endIn = h('input', { type: 'text', placeholder: 'end, e.g. 1:45', spellcheck: false });
    const goBtn = h('button', { class: 'btn primary', type: 'button', text: 'Convert' });
    const clearBtn = h('button', { class: 'btn ghost', type: 'button', text: 'Clear list', hidden: true });

    const save = () => store.set('media.opts', opts);
    const set = (key) => (value) => { opts[key] = isNaN(Number(value)) || value === '' ? value : Number(value); save(); paintOptions(); paintButtons(); };

    function paintOptions() {
      clear(optionBox);
      const field = (label, control) => h('label', { class: 'field' }, h('span', { text: label }), control);
      if (opts.kind === 'audio') {
        optionBox.append(field('Format', select(AUDIO, opts.audioFormat, set('audioFormat'))));
        if (!LOSSLESS.includes(opts.audioFormat)) {
          optionBox.append(field('Quality', select([[128, '128 kbps · small'], [192, '192 kbps · good'], [256, '256 kbps · great'], [320, '320 kbps · best']], opts.bitrate, set('bitrate'))));
        }
      } else if (opts.kind === 'video') {
        optionBox.append(
          field('Format', select([['mp4', 'MP4 (plays everywhere)'], ['webm', 'WEBM']], opts.videoFormat, set('videoFormat'))),
          field('Quality', select([['high', 'High'], ['balanced', 'Balanced'], ['small', 'Small file'], ['copy', 'Original (no re-encode, fastest)']], opts.quality, set('quality'))));
        if (opts.quality !== 'copy') {
          optionBox.append(field('Size', select([[0, 'Keep original'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']], opts.height, set('height'))));
        }
        optionBox.append(h('label', { class: 'check', style: { alignSelf: 'end', paddingBottom: '9px' } },
          h('input', { type: 'checkbox', checked: opts.mute, onchange: (e) => { opts.mute = e.target.checked; save(); } }), 'Remove sound'));
      } else {
        optionBox.append(
          field('Width', select([[320, '320 px'], [480, '480 px'], [640, '640 px'], [800, '800 px']], opts.width, set('width'))),
          field('Smoothness', select([[10, '10 fps · small'], [12, '12 fps'], [15, '15 fps'], [24, '24 fps · smooth']], opts.fps, set('fps'))));
      }
    }

    const targetFormat = () => (opts.kind === 'audio' ? opts.audioFormat : opts.kind === 'video' ? opts.videoFormat : 'gif');

    function describe(item) {
      const bits = [fmtBytes(item.size)];
      const info = item.info;
      if (info) {
        if (info.duration) bits.push(fmtDur(info.duration));
        if (info.video) bits.push(`${info.video.width || '?'}×${info.video.height || '?'} ${info.video.codec}`);
        if (info.audio) bits.push(info.audio.codec + ' audio');
      }
      return bits.join(' · ');
    }

    function paintItem(item) {
      const row = item.el;
      clear(row);
      const main = h('div', { class: 'item-main' }, h('div', { class: 'item-title', text: item.name, title: item.name }));
      const side = [];
      if (item.state === 'uploading') {
        main.append(item.bar, h('div', { class: 'item-sub', text: 'Loading into Hub…' }));
      } else if (item.state === 'working') {
        main.append(item.bar, h('div', { class: 'item-sub', text: item.message || 'Converting…' }));
        side.push(h('button', { class: 'btn sm danger', type: 'button', text: 'Cancel', onclick: () => item.jobId && api.post(`/api/jobs/${item.jobId}/cancel`).catch(() => {}) }));
      } else if (item.state === 'queued') {
        main.append(h('div', { class: 'item-sub', text: 'Waiting for its turn…' }));
      } else if (item.state === 'done') {
        main.append(h('div', { class: 'item-sub', text: `✓ ${item.output.name} · ${fmtBytes(item.output.size)}` }));
        side.push(h('button', { class: 'btn sm', type: 'button', text: 'Show in folder', onclick: () => api.post('/api/reveal', { jobId: item.jobId }).catch((e) => toast(e.message, 'bad')) }));
        side.push(h('button', { class: 'btn sm ghost', type: 'button', text: 'Again', title: 'Convert again with the current settings', onclick: () => { item.state = 'ready'; paintItem(item); paintButtons(); } }));
      } else if (item.state === 'error') {
        main.append(h('div', { class: 'item-sub', style: { color: 'var(--bad)', whiteSpace: 'normal' }, text: item.error }));
      } else {
        main.append(h('div', { class: 'item-sub', text: describe(item) }));
      }
      if (item.state !== 'working' && item.state !== 'uploading') {
        side.push(h('button', { class: 'icon-btn', type: 'button', title: 'Remove', text: '✕', onclick: () => remove(item) }));
      }
      row.append(main, ...side);
    }

    function paintButtons() {
      const ready = items.filter((i) => i.state === 'ready' || (i.state === 'error' && i.uploadId)).length;
      goBtn.textContent = ready > 1 ? `Convert ${ready} files to ${targetFormat().toUpperCase()}` : `Convert to ${targetFormat().toUpperCase()}`;
      goBtn.disabled = !ready || !ctx.has('ffmpeg');
      clearBtn.hidden = !items.length;
    }

    function remove(item) {
      items.splice(items.indexOf(item), 1);
      item.el.remove();
      if (item.uploadId) api.post('/api/upload/release', { id: item.uploadId }).catch(() => {});
      paintButtons();
    }

    async function add(file) {
      const item = { name: file.name, size: file.size, state: 'uploading', bar: progressBar(), el: h('div', { class: 'item' }) };
      items.push(item);
      list.append(item.el);
      paintItem(item);
      paintButtons();
      try {
        const up = await api.upload('/api/upload?name=' + encodeURIComponent(file.name), file, (f) => item.bar.set(f));
        item.uploadId = up.id;
        item.info = up.info;
        if (ctx.has('ffmpeg') && !up.info) { item.state = 'error'; item.error = 'ffmpeg could not read this file — is it really audio or video?'; item.uploadId = null; }
        else item.state = 'ready';
      } catch (err) {
        item.state = 'error';
        item.error = err.message;
      }
      if (items.includes(item)) { paintItem(item); paintButtons(); }
    }

    async function convertOne(item, options) {
      item.state = 'working';
      item.bar = progressBar();
      item.bar.set(null);
      item.message = 'Starting…';
      paintItem(item);
      try {
        const first = await api.post('/api/media/convert', { uploadId: item.uploadId, options });
        item.jobId = first.id;
        const sub = () => item.el.querySelector('.item-sub');
        const job = await watchJob(first.id, (j) => { item.bar.set(j.progress); item.message = j.message; const s = sub(); if (s) s.textContent = j.message || ''; });
        if (job.state === 'done') { item.state = 'done'; item.output = job.outputs[0]; }
        else if (job.state === 'cancelled') { item.state = 'ready'; }
        else { item.state = 'error'; item.error = job.error || 'Conversion failed.'; }
      } catch (err) {
        item.state = 'error';
        item.error = err.message;
        if (err.status === 404) item.uploadId = null;
      }
      if (items.includes(item)) paintItem(item);
    }

    async function convertAll() {
      if (queueBusy) return;
      const start = parseTime(startIn.value), end = parseTime(endIn.value);
      if (Number.isNaN(start) || Number.isNaN(end)) { toast('Trim times look like 1:30 or 90 (seconds).', 'bad'); return; }
      if (start != null && end != null && end <= start) { toast('The end time has to be after the start time.', 'bad'); return; }
      const options = {
        format: targetFormat(), bitrate: opts.bitrate, quality: opts.quality, height: opts.height,
        mute: opts.mute, fps: opts.fps, width: opts.width, start: start || 0, end: end || 0,
      };
      const todo = items.filter((i) => i.state === 'ready' || (i.state === 'error' && i.uploadId));
      if (!todo.length) return;
      queueBusy = true;
      for (const item of todo) { item.state = 'queued'; paintItem(item); }
      paintButtons();
      for (const item of todo) {
        if (!items.includes(item) || item.state !== 'queued') continue;
        await convertOne(item, options);
      }
      queueBusy = false;
      paintButtons();
      const ok = todo.filter((i) => i.state === 'done').length;
      if (ok) toast(ok === 1 ? 'Saved ' + todo.find((i) => i.state === 'done').output.name : `Saved ${ok} files`);
    }

    goBtn.addEventListener('click', convertAll);
    clearBtn.addEventListener('click', () => { for (const item of [...items]) if (item.state !== 'working' && item.state !== 'uploading') remove(item); });

    const kindSeg = seg([{ value: 'audio', label: 'To audio' }, { value: 'video', label: 'To video' }, { value: 'gif', label: 'To GIF' }],
      opts.kind, (v) => { opts.kind = v; save(); paintOptions(); paintButtons(); });

    root.append(h('div', { class: 'stack' },
      needNote,
      dropzone({
        multiple: true, icon: '🎬', title: 'Drop videos or audio here',
        hint: 'MP4, MOV, MKV, WEBM, MP3, WAV, M4A… anything ffmpeg can read. Files never leave this PC.',
        accept: 'video/*,audio/*,.mkv,.mov,.flv,.avi,.wmv,.m4a,.opus,.ogg,.flac,.ts,.3gp',
        onFiles: (files) => files.forEach(add),
      }),
      h('div', { class: 'card stack' },
        h('div', { class: 'row between' }, kindSeg),
        optionBox,
        h('div', { class: 'cols' },
          h('label', { class: 'field' }, h('span', { text: 'Trim from (optional)' }), startIn),
          h('label', { class: 'field' }, h('span', { text: 'Trim to (optional)' }), endIn))),
      list,
      h('div', { class: 'row' }, goBtn, clearBtn,
        h('span', { class: 'muted small grow', id: 'mediaSaveNote' }))));

    paintOptions();
    paintButtons();
    ctx.onStatus((s) => {
      needNote.hidden = !s.checked || !s.online || ctx.has('ffmpeg');
      const noteEl = root.querySelector('#mediaSaveNote');
      if (noteEl) noteEl.textContent = s.online ? 'Saves to ' + s.outDir : 'Helper offline — run “Start Hub.bat”.';
      paintButtons();
    });
  },
};
