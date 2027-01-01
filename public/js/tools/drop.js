// Phone Drop — send files between this PC and a phone on the same Wi-Fi.
import { h, clear, api, copy, toast, dropzone, progressBar, fmtBytes } from '../ui.js';
import { encodeQr, drawQr } from './qr.js';

export default {
  id: 'drop',
  name: 'Phone Drop',
  icon: '📲',
  group: 'Handy',
  desc: 'Scan a code to send files between your phone and this PC.',
  keywords: ['phone', 'send', 'transfer', 'wifi', 'airdrop', 'share', 'mobile', 'android', 'iphone', 'files', 'photos'],

  mount(root, ctx) {
    let state = { on: false };
    let shownUrl = null, seenCount = null, timer = null;

    const startBtn = h('button', { class: 'btn primary', type: 'button', text: 'Start Phone Drop' });
    const off = h('div', { class: 'card stack' },
      h('p', { text: 'Start it, scan the code with your phone’s camera, and a page opens where you can send files to this PC or save files from it. Nothing to install, and nothing goes through the internet.' }),
      h('p', { class: 'muted small', text: 'Your phone has to be on the same Wi-Fi or router as this PC. Use it at home, not on public Wi-Fi: anyone who can see the code can send you files and take the ones you offer.' }),
      h('div', { class: 'row' }, startBtn));
    const ended = h('div', { class: 'note', hidden: true });

    const code = h('canvas', { class: 'qr-view', width: 1, height: 1 });
    const link = h('button', { class: 'btn sm mono', type: 'button', title: 'Copy the address', style: { whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'left' }, onclick: () => copy(state.url, 'the address') });
    const chip = h('span', { class: 'chip' });
    const until = h('span', { class: 'muted small' });
    const ipSel = h('select', { onchange: () => start(ipSel.value) });
    const ipBox = h('label', { class: 'field', hidden: true }, h('span', { text: 'Phone can’t open it? Try another network' }), ipSel);
    const stopBtn = h('button', { class: 'btn danger', type: 'button', text: 'Stop' });
    const offers = h('div', { class: 'list' });
    const sending = h('div', { class: 'list' });
    const inbox = h('div', { class: 'list' });
    const inboxEmpty = h('p', { class: 'muted', text: 'Files you send from the phone show up here.' });
    const on = h('div', { class: 'stack', hidden: true, style: { gap: '22px' } },
      h('div', { class: 'card drop-live' }, code,
        h('div', { class: 'stack' },
          h('div', { class: 'row' }, chip, until),
          h('p', { text: 'Scan this with your phone’s camera, or type the address into its browser:' }),
          h('div', null, link), ipBox, h('div', { class: 'row' }, stopBtn))),
      h('section', { class: 'stack' }, h('h2', { text: 'Send to the phone' }),
        dropzone({ multiple: true, icon: '📤', title: 'Drop files for the phone', hint: 'They appear on the phone’s page with a Save button.', onFiles: (files) => files.reduce((p, f) => p.then(() => offer(f)), Promise.resolve()) }),
        sending, offers),
      h('section', { class: 'stack' },
        h('div', { class: 'row between' }, h('h2', { text: 'From the phone' }),
          h('button', { class: 'btn ghost sm', type: 'button', text: 'Open folder', onclick: () => api.post('/api/drop/folder').catch((e) => toast(e.message, 'bad')) })),
        inboxEmpty, inbox));

    const row = (title, sub, ...side) => h('div', { class: 'item' }, h('div', { class: 'item-main' }, h('div', { class: 'item-title', text: title, title }), sub), ...side);

    async function apply(next) {
      const was = state.on;
      state = next;
      off.hidden = state.on;
      on.hidden = !state.on;
      ended.hidden = state.on || !state.lastStop;
      ended.textContent = state.lastStop || '';
      if (!state.on) { shownUrl = null; seenCount = null; if (was) clear(sending); return; }

      if (shownUrl !== state.url) {
        shownUrl = state.url;
        link.textContent = state.url;
        const pic = drawQr(await encodeQr(state.url), 560);
        code.width = pic.width; code.height = pic.height;
        code.getContext('2d').drawImage(pic, 0, 0);
        clear(ipSel);
        for (const a of state.addresses) ipSel.append(h('option', { value: a.ip, text: `${a.ip} (${a.name})`, selected: a.ip === state.ip }));
        ipBox.hidden = state.addresses.length < 2;
      }
      chip.className = 'chip ' + (state.seen ? 'good' : '');
      chip.textContent = state.seen ? 'Phone connected' : 'Waiting for a phone';
      until.textContent = 'Closes by itself at ' + new Date(state.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

      clear(offers);
      for (const f of state.files) {
        offers.append(row(f.name, h('div', { class: 'item-sub', text: fmtBytes(f.size) + (f.taken ? ' · ✓ saved on the phone' : ' · waiting for the phone') }),
          h('button', { class: 'icon-btn', type: 'button', title: 'Stop offering this', text: '✕', onclick: () => api.post('/api/drop/remove', { id: f.id }).then(apply).catch((e) => toast(e.message, 'bad')) })));
      }
      clear(inbox);
      for (const f of state.incoming) {
        const bar = progressBar();
        bar.set(f.size ? f.got / f.size : null);
        inbox.append(row(f.name, bar));
      }
      for (const f of state.received) inbox.append(row(f.name, h('div', { class: 'item-sub', text: '✓ ' + fmtBytes(f.size) })));
      inboxEmpty.hidden = state.incoming.length + state.received.length > 0;
      if (seenCount != null && state.received.length > seenCount) toast('Got ' + state.received[0].name);
      seenCount = state.received.length;
    }

    async function poll() {
      clearTimeout(timer);
      if (!root.classList.contains('active') || document.hidden) return;
      try { await apply(await api.get('/api/drop')); } catch { /* the sidebar already says the helper is offline */ }
      if (state.on) timer = setTimeout(poll, state.incoming.length ? 500 : 1500);
    }

    async function start(ip) {
      startBtn.disabled = true;
      try { await apply(await api.post('/api/drop/start', { ip: ip || '' })); poll(); } catch (err) { toast(err.message, 'bad'); }
      startBtn.disabled = false;
    }

    async function offer(file) {
      const bar = progressBar();
      const el = row(file.name, bar);
      sending.append(el);
      try { await apply(await api.upload('/api/drop/add?name=' + encodeURIComponent(file.name), file, (f) => bar.set(f))); } catch (err) { toast(err.message, 'bad'); }
      el.remove();
    }

    startBtn.addEventListener('click', () => start());
    stopBtn.addEventListener('click', () => api.post('/api/drop/stop').then(apply).catch((e) => toast(e.message, 'bad')));
    root.addEventListener('hub:show', poll);
    document.addEventListener('visibilitychange', poll);
    ctx.onStatus((s) => { startBtn.disabled = !s.online; });

    root.append(h('div', { class: 'stack' }, ended, off, on));
  },
};
