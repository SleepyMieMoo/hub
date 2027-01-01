// Setup — helper status, one-click installs, save folder, shortcuts.
import { h, clear, api, toast, watchJob, progressBar, HOSTED } from '../ui.js';

const ORDER = ['ffmpeg', 'ytdlp', 'pdf', 'emoji', 'bg'];

export default {
  id: 'setup',
  name: HOSTED ? 'About' : 'Setup',
  icon: HOSTED ? 'ℹ️' : '⚙️',
  group: 'Hub',
  desc: HOSTED ? 'What this web version can do, and shortcuts.' : 'Helpers, save folder and shortcuts.',
  keywords: ['settings', 'install', 'ffmpeg', 'yt-dlp', 'update', 'folder', 'quit', 'help'],

  mount(root, ctx) {
    if (HOSTED) {
      const keys = [['Ctrl K', 'Jump to any tool by typing its name'], ['Alt 1 … Alt 9', 'Switch straight to a tool in the sidebar'], ['Enter', 'In Emoji search: copy the first result']];
      root.append(h('div', { class: 'stack', style: { gap: '22px' } },
        h('section', { class: 'stack' },
          h('h2', { text: 'Web version' }),
          h('p', { text: 'Everything here runs inside your browser. Your text, pictures and PDFs are never uploaded anywhere.' }),
          h('p', { class: 'muted', text: 'The audio and video converter, Compress, the link downloader and Phone Drop only exist in the PC version of Hub, because they need things a web page cannot do.' }),
          h('p', { class: 'muted small', text: 'Remove BG downloads the RMBG-1.4 model from huggingface.co the first time (about 44 MB). That model is free for personal, non-commercial use only.' })),
        h('section', { class: 'stack' },
          h('h2', { text: 'Shortcuts' }),
          h('div', { class: 'list' }, keys.map(([k, what]) => h('div', { class: 'item' }, h('kbd', { text: k }), h('span', { text: what })))))));
      return;
    }
    const offline = h('div', { class: 'note bad', hidden: true }, h('div', null,
      h('strong', { text: 'The Hub helper is not running. ' }),
      'Double-click “Start Hub.bat” in the Hub folder, then come back to this tab. ',
      'Fancy Text, Emoji, Text and Images still work without it.'));
    const helperList = h('div', { class: 'list' });
    const installAll = h('button', { class: 'btn primary', type: 'button', text: 'Install everything missing', hidden: true });
    const folderInput = h('input', { type: 'text', spellcheck: false, placeholder: 'C:\\Users\\you\\Downloads' });
    const folderNote = h('p', { class: 'muted small' });
    const running = new Map(); // component -> { bar, text }

    async function runJob(what, startCall, label) {
      if (running.has(what)) return;
      const bar = progressBar();
      const text = h('div', { class: 'item-sub', text: 'Starting…' });
      running.set(what, { bar, text });
      paint(ctx.status);
      try {
        const first = await startCall();
        const job = await watchJob(first.id, (j) => { bar.set(j.progress); text.textContent = j.message || ''; });
        if (job.state === 'done') toast(job.message || label + ' is ready');
        else if (job.state === 'error') toast(job.error || label + ' failed', 'bad');
      } catch (err) {
        toast(err.message, 'bad');
      } finally {
        running.delete(what);
        await ctx.refreshStatus();
      }
    }

    const install = (what, name) => runJob(what, () => api.post('/api/install', { what }), name);

    function helperRow(key, s) {
      const info = s.catalog[key];
      const state = s.tools[key] || { ok: false };
      const busy = running.get(key);
      const chip = state.ok
        ? h('span', { class: 'chip good', text: state.version ? 'Installed · ' + state.version : 'Installed' })
        : h('span', { class: 'chip warn', text: 'Not installed' });
      const buttons = [];
      if (!busy) {
        if (!state.ok) buttons.push(h('button', { class: 'btn primary sm', type: 'button', text: 'Install', onclick: () => install(key, info.name) }));
        else if (key === 'ytdlp' && state.bundled) buttons.push(h('button', { class: 'btn sm', type: 'button', text: 'Update', title: 'Sites change often — update when downloads start failing', onclick: () => runJob(key, () => api.post('/api/ytdlp/update'), 'yt-dlp') }));
        else if (key === 'pdf' || key === 'emoji' || key === 'bg' || state.bundled) buttons.push(h('button', { class: 'btn ghost sm', type: 'button', text: 'Reinstall', onclick: () => install(key, info.name) }));
      }
      return h('div', { class: 'item' },
        h('div', { class: 'item-main' },
          h('div', { class: 'row', style: { gap: '8px' } }, h('span', { class: 'item-title', text: info.name }), chip),
          h('div', { class: 'item-sub', text: info.purpose }),
          busy ? [busy.bar, busy.text]
            : h('div', { class: 'item-sub', text: state.ok && state.path && !state.bundled && (key === 'ffmpeg' || key === 'ytdlp')
              ? 'Using the copy already on this PC: ' + state.path
              : `${info.size} · from ${info.source}` })),
        buttons);
    }

    function paint(s) {
      offline.hidden = s.online !== false || !s.checked;
      clear(helperList);
      if (!s.online) { installAll.hidden = true; return; }
      for (const key of ORDER) if (s.catalog[key]) helperList.append(helperRow(key, s));
      const missing = ORDER.filter((k) => !(s.tools[k] && s.tools[k].ok));
      installAll.hidden = missing.length < 2 || running.size > 0;
      if (document.activeElement !== folderInput) folderInput.value = s.outDir || '';
      folderInput.disabled = !!s.outDirLocked;
      folderNote.textContent = s.outDirLocked
        ? 'This folder was fixed when Hub was started, so it cannot be changed here.'
        : 'Converted files and downloads are saved here. Leave it empty to go back to your Downloads folder.';
    }

    installAll.addEventListener('click', async () => {
      const s = ctx.status;
      const missing = ORDER.filter((k) => !(s.tools[k] && s.tools[k].ok));
      await Promise.all(missing.map((k) => install(k, s.catalog[k].name)));
    });

    async function saveFolder() {
      try {
        const res = await api.post('/api/settings', { outDir: folderInput.value });
        folderInput.value = res.outDir;
        toast('Saving to ' + res.outDir);
        ctx.refreshStatus();
      } catch (err) { toast(err.message, 'bad'); }
    }
    folderInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveFolder(); });

    const keys = [['Ctrl K', 'Jump to any tool by typing its name'], ['Alt 1 … Alt 9', 'Switch straight to a tool in the sidebar'], ['Enter', 'In Emoji search: copy the first result']];

    root.append(h('div', { class: 'stack', style: { gap: '22px' } },
      offline,
      h('section', { class: 'stack' },
        h('div', { class: 'row between' }, h('h2', { text: 'Helpers' }), installAll),
        h('p', { class: 'muted small', text: 'Everything runs on this PC. These are the free programs and data files Hub uses; each one is downloaded into the Hub folder only when you click Install.' }),
        helperList),
      h('section', { class: 'stack' },
        h('h2', { text: 'Save folder' }),
        h('div', { class: 'row' },
          h('div', { class: 'grow' }, folderInput),
          h('button', { class: 'btn', type: 'button', text: 'Save', onclick: saveFolder }),
          h('button', { class: 'btn ghost', type: 'button', text: 'Open folder', onclick: () => api.post('/api/reveal', {}).catch((e) => toast(e.message, 'bad')) })),
        folderNote),
      h('section', { class: 'stack' },
        h('h2', { text: 'Shortcuts' }),
        h('div', { class: 'list' }, keys.map(([k, what]) => h('div', { class: 'item' }, h('kbd', { text: k }), h('span', { text: what }))))),
      h('section', { class: 'stack' },
        h('h2', { text: 'Hub itself' }),
        h('div', { class: 'row' },
          h('button', {
            class: 'btn danger', type: 'button', text: 'Quit Hub',
            onclick: async () => {
              try { await api.post('/api/quit'); toast('Hub stopped. Run “Start Hub.bat” to start it again.'); } catch (err) { toast(err.message, 'bad'); }
              setTimeout(() => ctx.refreshStatus(), 600);
            },
          }),
          h('span', { class: 'muted small', text: 'Stops the background helper. Closing this tab alone leaves it running so Hub opens instantly next time.' })))));

    ctx.onStatus(paint);
    root.addEventListener('hub:show', () => ctx.refreshStatus());
  },
};
