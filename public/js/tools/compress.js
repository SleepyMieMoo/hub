// Compress — squeeze a video or sound file under a size you choose (ffmpeg on this PC).
import { h, clear, api, toast, store, seg, dropzone, progressBar, watchJob, fmtDur, parseTime } from '../ui.js';

const PRESETS = [{ value: 10, label: '10 MB', title: 'Discord without Nitro' }, { value: 25, label: '25 MB', title: 'Most email' }, { value: 50, label: '50 MB' }, { value: 100, label: '100 MB' }, { value: 0, label: 'Other…' }];
const mb = (n) => (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + ' MB';

export default {
  id: 'compress',
  name: 'Compress',
  icon: '📦',
  group: 'Convert',
  desc: 'Get a video or sound file under a size, like 10 MB for Discord.',
  keywords: ['compress', 'shrink', 'size', 'discord', 'email', 'limit', 'smaller', 'video', 'mb', 'reduce', '10mb', '25mb'],
  needs: ['ffmpeg'],

  mount(root, ctx) {
    const opts = { preset: 10, custom: 8, ...store.get('compress.opts', {}) };
    const save = () => store.set('compress.opts', opts);
    const target = () => opts.preset || Number(customIn.value) || 0;
    let item = null; // { name, size, id, info }
    let jobId = null;

    const needNote = h('div', { class: 'note warn', hidden: true }, h('div', null,
      h('strong', { text: 'ffmpeg isn’t set up yet. ' }), 'Add it in ', h('a', { href: '#/setup', text: 'Setup' }), ' (one click).'));
    const customIn = h('input', { type: 'number', min: 0.1, max: 20000, step: 'any', value: opts.custom, style: { width: '110px' }, oninput: () => { opts.custom = Number(customIn.value) || opts.custom; save(); paint(); } });
    const customBox = h('label', { class: 'check', hidden: opts.preset !== 0 }, customIn, 'MB');
    const startIn = h('input', { type: 'text', placeholder: 'start, e.g. 0:30', spellcheck: false, oninput: () => paint() });
    const endIn = h('input', { type: 'text', placeholder: 'end, e.g. 1:45', spellcheck: false, oninput: () => paint() });
    const fileBox = h('div', { class: 'list' });
    const goBtn = h('button', { class: 'btn primary', type: 'button', disabled: true });
    const where = h('span', { class: 'muted small grow' });
    const result = h('div', { class: 'list' });

    function paint() {
      const size = target();
      goBtn.textContent = size ? `Make it under ${size} MB` : 'Type a size first';
      goBtn.disabled = !item?.info || !size || !!jobId || !ctx.has('ffmpeg');
      clear(fileBox);
      if (!item) return;
      const bits = [mb(item.size)];
      if (item.info?.duration) bits.push(fmtDur(item.info.duration));
      if (item.info?.video) bits.push(`${item.info.video.width}×${item.info.video.height}`);
      const small = item.info && size && item.size <= size * 1e6 && !startIn.value.trim() && !endIn.value.trim();
      fileBox.append(h('div', { class: 'item' },
        h('div', { class: 'item-main' }, h('div', { class: 'item-title', text: item.name, title: item.name }),
          item.bar || h('div', { class: 'item-sub', style: item.error ? { color: 'var(--bad)' } : null, text: item.error || bits.join(' · ') + (small ? ` · already under ${size} MB` : '') })),
        jobId || item.bar ? null : h('button', { class: 'icon-btn', type: 'button', title: 'Remove', text: '✕', onclick: () => { release(); paint(); } })));
      if (small) goBtn.disabled = true;
    }

    function release() {
      if (item?.id) api.post('/api/upload/release', { id: item.id }).catch(() => {});
      item = null;
    }

    async function add(file) {
      if (jobId) { toast('Still working on the last one…'); return; }
      release();
      const mine = item = { name: file.name, size: file.size, bar: progressBar() };
      paint();
      try {
        const up = await api.upload('/api/upload?name=' + encodeURIComponent(file.name), file, (f) => mine.bar.set(f));
        mine.id = up.id;
        mine.info = up.info;
        if (!up.info) mine.error = ctx.has('ffmpeg') ? 'This does not look like a video or sound file.' : 'ffmpeg is needed to read this file.';
      } catch (err) { mine.error = err.message; }
      mine.bar = null;
      if (item !== mine) { if (mine.id) api.post('/api/upload/release', { id: mine.id }).catch(() => {}); return; }
      paint();
    }

    async function go() {
      const start = parseTime(startIn.value), end = parseTime(endIn.value);
      if (Number.isNaN(start) || Number.isNaN(end)) { toast('Times look like 1:30 or 90 (seconds).', 'bad'); return; }
      const bar = progressBar(), sub = h('div', { class: 'item-sub', text: 'Starting…', style: { whiteSpace: 'normal' } }), side = h('div', { class: 'row', style: { gap: '8px' } });
      const row = h('div', { class: 'item' }, h('div', { class: 'item-main' }, h('div', { class: 'item-title', text: item.name }), bar, sub), side);
      const before = item.size;
      bar.set(null);
      result.prepend(row);
      goBtn.disabled = true;
      try {
        const first = await api.post('/api/media/compress', { uploadId: item.id, targetMB: target(), start: start || 0, end: end || 0 });
        jobId = first.id;
        side.append(h('button', { class: 'btn sm danger', type: 'button', text: 'Cancel', onclick: () => api.post(`/api/jobs/${first.id}/cancel`).catch(() => {}) }));
        paint();
        const job = await watchJob(first.id, (j) => { bar.set(j.progress); sub.textContent = j.message || ''; });
        clear(side);
        bar.remove();
        if (job.state === 'done') {
          const f = job.outputs[0];
          sub.textContent = `✓ ${f.name} · ${mb(before)} → ${mb(f.size)}`;
          side.append(h('button', { class: 'btn sm', type: 'button', text: 'Show in folder', onclick: () => api.post('/api/reveal', { jobId: job.id }).catch((e) => toast(e.message, 'bad')) }));
          toast('Saved ' + f.name);
        } else if (job.state === 'cancelled') row.remove();
        else throw new Error(job.error || 'Compressing failed.');
      } catch (err) {
        bar.remove();
        clear(side);
        sub.textContent = err.message;
        sub.style.color = 'var(--bad)';
        if (err.status === 404 && item) item.error = 'Add this file again.';
      }
      jobId = null;
      paint();
    }
    goBtn.addEventListener('click', go);

    root.append(h('div', { class: 'stack' },
      needNote,
      dropzone({ accept: 'video/*,audio/*,.mkv,.mov,.flv,.avi,.wmv,.m4a,.opus,.ogg,.flac,.ts,.3gp', icon: '📦', title: 'Drop a video or sound file', hint: 'It stays on this PC. Your original is not changed.', onFiles: ([f]) => add(f) }),
      fileBox,
      h('div', { class: 'card stack' },
        h('div', { class: 'row' }, h('span', { class: 'label', text: 'Keep it under' }),
          seg(PRESETS, opts.preset, (v) => { opts.preset = v; customBox.hidden = v !== 0; save(); paint(); }), customBox),
        h('div', { class: 'cols' },
          h('label', { class: 'field' }, h('span', { text: 'Only keep from (optional)' }), startIn),
          h('label', { class: 'field' }, h('span', { text: 'to (optional)' }), endIn)),
        h('p', { class: 'muted small', text: 'Long videos get blurrier the harder you squeeze. Keeping only the part you need looks much better.' })),
      h('div', { class: 'row' }, goBtn, where),
      result));

    paint();
    ctx.onStatus((s) => {
      needNote.hidden = !s.checked || !s.online || ctx.has('ffmpeg');
      where.textContent = s.online ? 'Saves to ' + s.outDir : 'Helper offline — run “Start Hub.bat”.';
      paint();
    });
  },
};
