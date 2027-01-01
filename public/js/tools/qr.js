// QR Codes — make one from a link, text or Wi-Fi details, or read one from a picture.
import { h, clear, copy, toast, store, seg, dropzone, saveBlob, loadScript, debounce } from '../ui.js';
import { decodeImage, canvasToBlob, makeCanvas } from './image.js';

/** -> { count, dark(row, col) } for some text. Throws a friendly error when it is too long. */
export async function encodeQr(text, level = 'M') {
  await loadScript('vendor/qr/qrcode.js');
  const make = window.qrcode;
  make.stringToBytes = make.stringToBytesFuncs['UTF-8'];
  const code = make(0, level);
  code.addData(text, 'Byte');
  try { code.make(); } catch { throw new Error('That is too much text for one QR code.'); }
  return { count: code.getModuleCount(), dark: (r, c) => code.isDark(r, c) };
}

const QUIET = 4; // the blank border scanners need

/** Draw a code at roughly `size` pixels (each square is a whole number of pixels, so it stays crisp). */
export function drawQr(qr, size, dark = '#000000', light = '#ffffff') {
  const cells = qr.count + QUIET * 2;
  const unit = Math.max(1, Math.round(size / cells));
  const canvas = makeCanvas(cells * unit, cells * unit);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = light;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = dark;
  for (let r = 0; r < qr.count; r++) for (let c = 0; c < qr.count; c++) if (qr.dark(r, c)) g.fillRect((c + QUIET) * unit, (r + QUIET) * unit, unit, unit);
  return canvas;
}

export function svgQr(qr, dark, light) {
  const cells = qr.count + QUIET * 2;
  let d = '';
  for (let r = 0; r < qr.count; r++) for (let c = 0; c < qr.count; c++) if (qr.dark(r, c)) d += `M${c + QUIET} ${r + QUIET}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cells} ${cells}" shape-rendering="crispEdges"><rect width="${cells}" height="${cells}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

/** Find a QR code in a drawable. Tries a few sizes, because both tiny and huge codes can be missed. */
export async function decodeQr(source, width, height) {
  await loadScript('vendor/qr/jsQR.js');
  const tried = new Set();
  for (const side of [1200, 700, 2000, 400]) {
    const scale = Math.min(side / Math.max(width, height), 3);
    const w = Math.max(1, Math.round(width * scale)), hh = Math.max(1, Math.round(height * scale));
    if (tried.has(w)) continue;
    tried.add(w);
    const c = makeCanvas(w, hh);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; // see-through pictures read as white paper
    g.fillRect(0, 0, w, hh);
    g.drawImage(source, 0, 0, w, hh);
    const hit = window.jsQR(g.getImageData(0, 0, w, hh).data, w, hh);
    if (hit && hit.data) return hit.data;
  }
  return null;
}

const wifiEscape = (s) => s.replace(/([\\;,:"])/g, '\\$1');
export function wifiText({ name, password, security, hidden }) {
  return `WIFI:T:${security};S:${wifiEscape(name)};${security === 'nopass' ? '' : `P:${wifiEscape(password)};`}${hidden ? 'H:true;' : ''};`;
}

export function parseWifi(text) {
  if (!/^WIFI:/i.test(text)) return null;
  const out = {};
  for (const m of text.slice(5).matchAll(/([A-Z]):((?:\\.|[^\\;])*);/gi)) out[m[1].toUpperCase()] = m[2].replace(/\\(.)/g, '$1');
  return out.S ? { name: out.S, password: out.P || '', security: out.T || 'nopass' } : null;
}

export default {
  id: 'qr',
  name: 'QR Codes',
  icon: '🔳',
  group: 'Handy',
  desc: 'Make a QR code for a link or Wi-Fi, or read one from a picture.',
  keywords: ['qr', 'code', 'barcode', 'scan', 'wifi', 'link', 'share', 'read', 'generate'],

  mount(root) {
    const opts = { dark: '#000000', light: '#ffffff', size: 1024, ...store.get('qr.opts', {}) };
    let kind = 'text';
    let current = null; // { qr, name }
    let turn = 0;

    /* ---------- make ---------- */

    const textIn = h('textarea', { placeholder: 'Paste a link or type any text…', spellcheck: false });
    const ssid = h('input', { type: 'text', placeholder: 'Exactly as it shows on your phone', spellcheck: false, autocomplete: 'off' });
    const pass = h('input', { type: 'text', spellcheck: false, autocomplete: 'off' });
    const security = h('select', null, h('option', { value: 'WPA', text: 'WPA / WPA2 / WPA3 (normal)' }), h('option', { value: 'WEP', text: 'WEP (very old)' }), h('option', { value: 'nopass', text: 'No password' }));
    const hiddenNet = h('input', { type: 'checkbox' });
    const field = (label, control) => h('label', { class: 'field' }, h('span', { text: label }), control);
    const passField = field('Password', pass);
    const wifiBox = h('div', { class: 'stack', hidden: true },
      h('div', { class: 'cols' }, field('Wi-Fi name', ssid), passField, field('Security', security)),
      h('label', { class: 'check' }, hiddenNet, 'This network is hidden'),
      h('p', { class: 'muted small', text: 'Anyone who scans this code can read the password. It is not saved by Hub.' }));

    const view = h('canvas', { class: 'qr-view', width: 1, height: 1 });
    const empty = h('p', { class: 'muted', text: 'Your code shows up here as you type.' });
    const warn = h('div', { class: 'note warn', hidden: true });
    const savePng = h('button', { class: 'btn primary', type: 'button', text: 'Save PNG' });
    const saveSvg = h('button', { class: 'btn', type: 'button', text: 'Save SVG', title: 'Stays sharp at any size, for printing' });
    const copyBtn = h('button', { class: 'btn', type: 'button', text: 'Copy picture' });
    const actions = h('div', { class: 'row', hidden: true }, savePng, copyBtn, saveSvg);
    const colour = (key) => h('input', { type: 'color', value: opts[key], style: { width: '46px', height: '38px', padding: '3px' }, oninput: (e) => { opts[key] = e.target.value; store.set('qr.opts', opts); later(); } });
    const sizeSel = h('select', { onchange: (e) => { opts.size = Number(e.target.value); store.set('qr.opts', opts); } },
      [[512, 'Small · 512 px'], [1024, 'Medium · 1024 px'], [2048, 'Large · 2048 px']].map(([v, t]) => h('option', { value: String(v), text: t, selected: v === opts.size })));

    const content = () => (kind === 'text' ? textIn.value.trim()
      : ssid.value ? wifiText({ name: ssid.value, password: pass.value, security: security.value, hidden: hiddenNet.checked }) : '');

    async function paint() {
      const mine = ++turn;
      passField.hidden = security.value === 'nopass';
      const text = content();
      warn.hidden = true;
      if (!text) { current = null; view.hidden = true; empty.hidden = false; actions.hidden = true; return; }
      try {
        const qr = await encodeQr(text);
        const pic = drawQr(qr, 600, opts.dark, opts.light);
        // Read it back before offering it, so an unscannable colour pair gets caught here.
        const readable = (await decodeQr(pic, pic.width, pic.height)) === text;
        if (mine !== turn) return;
        current = { qr, name: kind === 'wifi' ? 'wifi-qr' : 'qr-code' };
        view.width = pic.width;
        view.height = pic.height;
        view.getContext('2d').drawImage(pic, 0, 0);
        view.hidden = false; empty.hidden = true; actions.hidden = false;
        if (!readable) { warn.textContent = 'Phones may not be able to scan this. Use a darker code on a lighter background.'; warn.hidden = false; }
      } catch (err) {
        if (mine !== turn) return;
        current = null; view.hidden = true; empty.hidden = true; actions.hidden = true;
        warn.textContent = err.message; warn.hidden = false;
      }
    }
    const later = debounce(paint, 120);
    for (const el of [textIn, ssid, pass]) el.addEventListener('input', later);
    for (const el of [security, hiddenNet]) el.addEventListener('change', paint);

    const png = () => canvasToBlob(drawQr(current.qr, opts.size, opts.dark, opts.light), 'image/png');
    savePng.addEventListener('click', async () => { if (current) { saveBlob(await png(), current.name + '.png'); toast('Saved ' + current.name + '.png'); } });
    saveSvg.addEventListener('click', () => { if (current) { saveBlob(new Blob([svgQr(current.qr, opts.dark, opts.light)], { type: 'image/svg+xml' }), current.name + '.svg'); toast('Saved ' + current.name + '.svg'); } });
    copyBtn.addEventListener('click', async () => {
      if (!current) return;
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); toast('Copied the QR code'); } catch { toast('Could not copy. Use Save PNG instead.', 'bad'); }
    });

    const makePane = h('div', { class: 'stack' },
      seg([{ value: 'text', label: 'Link or text' }, { value: 'wifi', label: 'Wi-Fi' }], kind, (v) => { kind = v; textIn.hidden = v !== 'text'; wifiBox.hidden = v !== 'wifi'; paint(); }),
      textIn, wifiBox,
      h('div', { class: 'card qr-stage' }, empty, view),
      warn,
      actions,
      h('div', { class: 'row' }, h('label', { class: 'check' }, colour('dark'), 'Code'), h('label', { class: 'check' }, colour('light'), 'Background'), h('div', { style: { width: '190px' } }, sizeSel)));

    /* ---------- read ---------- */

    const result = h('div', { class: 'card stack', hidden: true });

    function showResult(text) {
      clear(result);
      result.hidden = false;
      const wifi = parseWifi(text);
      if (wifi) {
        result.append(h('h2', { text: 'Wi-Fi details' }),
          h('div', null, 'Name: ', h('strong', { text: wifi.name })),
          wifi.password ? h('div', null, 'Password: ', h('strong', { class: 'mono', text: wifi.password })) : h('div', { text: 'No password' }),
          h('div', { class: 'row' },
            wifi.password ? h('button', { class: 'btn primary', type: 'button', text: 'Copy password', onclick: () => copy(wifi.password, 'the password') }) : null,
            h('button', { class: 'btn', type: 'button', text: 'Copy name', onclick: () => copy(wifi.name) })));
        return;
      }
      const isLink = /^https?:\/\/\S+$/i.test(text);
      result.append(h('h2', { text: isLink ? 'This code is a link' : 'This code says' }),
        h('div', { class: 'mono', style: { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }, text }),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', text: 'Copy', onclick: () => copy(text) }),
          isLink ? h('a', { class: 'btn', href: text, target: '_blank', rel: 'noopener noreferrer', text: 'Open link' }) : null),
        isLink ? h('p', { class: 'muted small', text: 'Check the address before you open it.' }) : null);
    }

    async function read(file) {
      let img;
      try {
        img = await decodeImage(file);
        const text = await decodeQr(img.source, img.width, img.height);
        if (text) showResult(text);
        else { result.hidden = true; toast('No QR code found. Try cropping closer to it.', 'bad'); }
      } catch (err) { toast(err.message, 'bad'); }
      if (img) img.close();
    }

    const readPane = h('div', { class: 'stack', hidden: true },
      dropzone({ accept: 'image/*', icon: '🔍', title: 'Drop a picture of a QR code', hint: 'Or press Ctrl+V to paste a screenshot.', onFiles: ([f]) => read(f) }),
      result);

    const mode = seg([{ value: 'make', label: 'Make one' }, { value: 'read', label: 'Read one' }], 'make', (v) => { makePane.hidden = v !== 'make'; readPane.hidden = v !== 'read'; });
    document.addEventListener('paste', (e) => {
      if (!root.classList.contains('active')) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      mode.set('read'); makePane.hidden = true; readPane.hidden = false;
      read(file);
    });

    root.append(h('div', { class: 'stack' }, mode, makePane, readPane));
    paint();
  },
};
