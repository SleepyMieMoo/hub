// Link → MP3 / MP4 — paste a video link, the local helper downloads it with yt-dlp.
import { h, clear, api, toast, store, seg, progressBar, watchJob, fmtBytes, fmtDur, debounce } from '../ui.js';

const AUDIO = [['mp3', 'MP3'], ['m4a', 'M4A'], ['opus', 'OPUS'], ['wav', 'WAV'], ['flac', 'FLAC']];
const QUALITIES = [['best', 'Best available'], ['2160', '4K (2160p)'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p']];
const looksLikeUrl = (s) => /^https?:\/\/\S+\.\S+/i.test(s.trim());

export default {
  id: 'grab',
  name: 'Link → MP3/MP4',
  icon: '⬇️',
  group: 'Convert',
  desc: 'Paste a video link and save it as audio or video.',
  keywords: ['youtube', 'yt', 'download', 'downloader', 'link', 'url', 'mp3', 'mp4', 'video', 'audio', 'playlist', 'yt-dlp'],
  needs: ['ytdlp', 'ffmpeg'],

  mount(root, ctx) {
    const opts = { kind: 'audio', audioFormat: 'mp3', quality: '1080', ...store.get('grab.opts', {}) };
    let info = null;
    let lookupSeq = 0;
    let playlist = false;

    const needNote = h('div', { class: 'note warn', hidden: true });
    const urlIn = h('input', { type: 'url', placeholder: 'Paste a link…  https://', spellcheck: false, autocomplete: 'off' });
    const pasteBtn = h('button', { class: 'btn', type: 'button', text: 'Paste' });
    const card = h('div', { class: 'card', hidden: true });
    const optionBox = h('div', { class: 'row' });
    const goBtn = h('button', { class: 'btn primary', type: 'button', text: 'Download', disabled: true });
    const jobList = h('div', { class: 'list' });
    const saveNote = h('span', { class: 'muted small grow' });

    const save = () => store.set('grab.opts', opts);

    function paintOptions() {
      clear(optionBox);
      const kindSeg = seg([{ value: 'audio', label: 'Audio' }, { value: 'video', label: 'Video' }], opts.kind, (v) => { opts.kind = v; save(); paintOptions(); });
      optionBox.append(kindSeg);
      if (opts.kind === 'audio') {
        optionBox.append(h('select', { style: { width: '130px' }, onchange: (e) => { opts.audioFormat = e.target.value; save(); paintGo(); } },
          AUDIO.map(([v, label]) => h('option', { value: v, text: label, selected: v === opts.audioFormat }))));
      } else {
        // Only offer sizes the video actually has (once we know them).
        const have = info && info.heights && info.heights.length ? Math.max(...info.heights) : Infinity;
        const usable = QUALITIES.filter(([v]) => v === 'best' || Number(v) <= have || have === Infinity);
        if (!usable.some(([v]) => v === opts.quality)) opts.quality = 'best';
        optionBox.append(h('select', { style: { width: '170px' }, onchange: (e) => { opts.quality = e.target.value; save(); paintGo(); } },
          usable.map(([v, label]) => h('option', { value: v, text: label, selected: v === opts.quality }))));
      }
      if (info && info.playlistCount > 1) {
        optionBox.append(h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: playlist, onchange: (e) => { playlist = e.target.checked; paintGo(); } }),
          `Whole playlist (${info.playlistCount} items)`));
      }
      paintGo();
    }

    function paintGo() {
      const label = opts.kind === 'audio' ? opts.audioFormat.toUpperCase() : 'MP4';
      goBtn.textContent = playlist ? `Download playlist as ${label}` : `Download ${label}`;
      goBtn.disabled = !looksLikeUrl(urlIn.value) || !ctx.has('ytdlp', 'ffmpeg');
    }

    function paintCard(state, payload) {
      clear(card);
      card.hidden = false;
      if (state === 'loading') {
        const bar = progressBar(); bar.set(null);
        card.append(h('div', { class: 'stack', style: { gap: '8px' } }, h('span', { class: 'muted', text: 'Looking that link up…' }), bar));
      } else if (state === 'error') {
        card.append(h('div', { class: 'stack', style: { gap: '6px' } },
          h('strong', { style: { color: 'var(--bad)' }, text: 'Could not read that link' }),
          h('span', { class: 'muted', text: payload }),
          h('span', { class: 'muted small' }, 'Sites change often. If this link works in your browser, try ', h('a', { href: '#/setup', text: 'updating yt-dlp in Setup' }), '.')));
      } else {
        const meta = [info.by, info.duration ? fmtDur(info.duration) : null, info.site, info.live ? 'LIVE' : null].filter(Boolean).join(' · ');
        card.append(h('div', { class: 'row', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
          info.thumbnail ? h('img', { class: 'thumb', src: info.thumbnail, alt: '', referrerPolicy: 'no-referrer', style: { width: '160px', height: '90px' } }) : null,
          h('div', { class: 'item-main' },
            h('div', { style: { fontWeight: '600' }, text: info.title }),
            h('div', { class: 'muted small', text: meta }))));
      }
    }

    async function lookup() {
      const url = urlIn.value.trim();
      const seq = ++lookupSeq;
      info = null;
      playlist = false;
      if (!looksLikeUrl(url)) { card.hidden = true; paintOptions(); return; }
      paintOptions();
      if (!ctx.has('ytdlp')) return;
      paintCard('loading');
      try {
        const res = await api.post('/api/grab/info', { url });
        if (seq !== lookupSeq) return;
        info = res;
        paintCard('ok');
      } catch (err) {
        if (seq !== lookupSeq) return;
        paintCard('error', err.message);
      }
      paintOptions();
    }

    async function start() {
      const url = urlIn.value.trim();
      if (!looksLikeUrl(url)) return;
      const title = info ? info.title : url;
      const bar = progressBar(); bar.set(null);
      const sub = h('div', { class: 'item-sub', text: 'Starting…' });
      const actions = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap' } });
      const row = h('div', { class: 'item' },
        info && info.thumbnail ? h('img', { class: 'thumb', src: info.thumbnail, alt: '', referrerPolicy: 'no-referrer' }) : null,
        h('div', { class: 'item-main' }, h('div', { class: 'item-title', text: title, title }), bar, sub),
        actions);
      jobList.prepend(row);
      const closeBtn = () => h('button', { class: 'icon-btn', type: 'button', title: 'Remove from list', text: '✕', onclick: () => row.remove() });
      try {
        const first = await api.post('/api/grab/download', { url, title, kind: opts.kind, audioFormat: opts.audioFormat, quality: opts.quality, playlist });
        actions.append(h('button', { class: 'btn sm danger', type: 'button', text: 'Cancel', onclick: () => api.post(`/api/jobs/${first.id}/cancel`).catch(() => {}) }));
        const job = await watchJob(first.id, (j) => { bar.set(j.progress); sub.textContent = j.message || ''; });
        clear(actions);
        bar.remove();
        if (job.state === 'done') {
          const total = job.outputs.reduce((n, o) => n + (o.size || 0), 0);
          sub.textContent = `✓ ${job.message} · ${fmtBytes(total)}`;
          actions.append(h('button', { class: 'btn sm', type: 'button', text: 'Show in folder', onclick: () => api.post('/api/reveal', { jobId: job.id }).catch((e) => toast(e.message, 'bad')) }), closeBtn());
          toast(job.message);
        } else if (job.state === 'cancelled') {
          sub.textContent = 'Cancelled';
          actions.append(closeBtn());
        } else {
          sub.textContent = job.error || 'Download failed.';
          sub.style.color = 'var(--bad)';
          sub.style.whiteSpace = 'normal';
          actions.append(closeBtn());
        }
      } catch (err) {
        bar.remove();
        clear(actions).append(closeBtn());
        sub.textContent = err.message;
        sub.style.color = 'var(--bad)';
        sub.style.whiteSpace = 'normal';
      }
    }

    const lookupSoon = debounce(lookup, 450);
    urlIn.addEventListener('input', () => { paintGo(); lookupSoon(); });
    urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !goBtn.disabled) start(); });
    goBtn.addEventListener('click', start);
    pasteBtn.addEventListener('click', async () => {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text) { toast('The clipboard is empty.', 'bad'); return; }
        urlIn.value = text;
        paintGo();
        lookup();
      } catch { toast('Click the box and press Ctrl+V instead.', 'bad'); urlIn.focus(); }
    });

    root.append(h('div', { class: 'stack' },
      needNote,
      h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('div', { class: 'grow' }, urlIn), pasteBtn),
      card,
      h('div', { class: 'row' }, optionBox, goBtn),
      h('div', { class: 'row' }, saveNote),
      jobList,
      h('p', { class: 'muted small', text: 'Works with most video sites, not just one. Only download things you’re allowed to: your own uploads, or videos whose creator or licence permits it.' })));

    paintOptions();
    ctx.onStatus((s) => {
      const missing = [['ytdlp', 'yt-dlp'], ['ffmpeg', 'ffmpeg']].filter(([k]) => !ctx.has(k)).map(([, name]) => name);
      needNote.hidden = !s.checked || !s.online || !missing.length;
      clear(needNote).append(h('div', null,
        h('strong', { text: `${missing.join(' and ')} ${missing.length > 1 ? 'aren’t' : 'isn’t'} set up yet. ` }),
        'Add ', missing.length > 1 ? 'them' : 'it', ' in ', h('a', { href: '#/setup', text: 'Setup' }), ' (one click each).'));
      saveNote.textContent = s.online ? 'Saves to ' + s.outDir : 'Helper offline — run “Start Hub.bat”.';
      paintGo();
    });
    root.addEventListener('hub:show', () => urlIn.focus());
  },
};
