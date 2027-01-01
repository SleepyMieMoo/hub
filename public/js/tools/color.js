// Colour Picker — pull colours out of a picture (or anywhere on screen), copy them, keep them.
import { h, clear, copy, toast, store, dropzone } from '../ui.js';
import { decodeImage } from './image.js';

const MAX_SIDE = 4096;
const MAX_SAVED = 48;

/* ---------- colour maths ---------- */

const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
export const toHex = ([r, g, b]) => '#' + hex2(r) + hex2(g) + hex2(b);

export function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, s * 100, l * 100];
}

/** "#abc", "aabbcc", "rgb(1, 2, 3)", "1 2 3" -> [r, g, b] or null */
export function parseColor(text) {
  const t = String(text).trim().toLowerCase();
  let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t);
  if (m) {
    const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
  }
  m = /^(?:rgba?\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(t);
  if (m) { const v = m.slice(1, 4).map(Number); return v.every((n) => n <= 255) ? v : null; }
  return null;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const inkOn = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff');

/** The colours that stand for a picture: group similar pixels, then keep the biggest distinct groups. */
export function mainColors(px, count = 8) {
  const buckets = new Map();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const key = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4;
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = [0, 0, 0, 0]);
    b[0] += px[i]; b[1] += px[i + 1]; b[2] += px[i + 2]; b[3]++;
  }
  const sorted = [...buckets.values()].sort((a, b) => b[3] - a[3]).map(([r, g, b, n]) => [r / n, g / n, b / n]);
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * 0.9, (a[1] - b[1]) * 1.2, (a[2] - b[2]) * 0.7);
  for (let gap = 64; gap >= 8; gap /= 2) {
    const picked = [];
    for (const c of sorted) {
      if (picked.every((p) => dist(p, c) >= gap)) picked.push(c);
      if (picked.length === count) return picked.map((p) => p.map(Math.round));
    }
    if (gap === 8) return picked.map((p) => p.map(Math.round));
  }
  return [];
}

export default {
  id: 'color',
  name: 'Colour Picker',
  icon: '🎨',
  group: 'Handy',
  desc: 'Pick colours from a picture, copy hex, RGB or HSL.',
  keywords: ['color', 'colour', 'hex', 'rgb', 'hsl', 'palette', 'eyedropper', 'swatch', 'shades', 'picker'],

  mount(root) {
    let rgb = parseColor(store.get('color.last', '#8b7bff')) || [139, 123, 255];
    let saved = store.get('color.saved', []).filter((c) => parseColor(c));

    /* ---------- the current colour ---------- */

    const big = h('div', { style: { width: '92px', height: '92px', borderRadius: '14px', border: '1px solid var(--line)', flex: 'none' } });
    const wheel = h('input', { type: 'color', title: 'Choose any colour', style: { width: '46px', height: '38px', padding: '3px' }, oninput: (e) => setColor(parseColor(e.target.value)) });
    const typed = h('input', { type: 'text', spellcheck: false, placeholder: 'Type #hex or r, g, b', style: { maxWidth: '200px' } });
    const values = h('div', { class: 'row', style: { gap: '8px' } });
    const shades = h('div', { class: 'swatches' });
    const keepBtn = h('button', { class: 'btn', type: 'button', text: 'Keep this colour', onclick: () => keep(toHex(rgb)) });
    const savedRow = h('div', { class: 'swatches' });
    const savedCard = h('section', { class: 'stack', hidden: true },
      h('div', { class: 'row between' }, h('h2', { text: 'Kept colours' }),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', text: 'Copy all', onclick: () => copy(saved.join('\n'), saved.length + ' colours') }),
          h('button', { class: 'btn ghost sm', type: 'button', text: 'Clear', onclick: () => { saved = []; store.set('color.saved', saved); paintSaved(); } }))),
      savedRow,
      h('p', { class: 'muted small', text: 'Click a colour to use it. Right-click to remove it.' }));

    function swatch(color, extra) {
      const code = toHex(color);
      return h('button', { class: 'swatch-btn', type: 'button', title: code, style: { background: code, color: inkOn(color) }, onclick: () => setColor(color), ...extra }, code.slice(1));
    }

    function setColor(next, { fromTyping } = {}) {
      if (!next) return;
      rgb = next.map((v) => Math.max(0, Math.min(255, Math.round(v))));
      const code = toHex(rgb), hsl = toHsl(rgb).map(Math.round);
      store.set('color.last', code);
      big.style.background = code;
      wheel.value = code;
      if (!fromTyping) typed.value = code;
      clear(values);
      for (const text of [code, `rgb(${rgb.join(', ')})`, `hsl(${hsl[0]}, ${hsl[1]}%, ${hsl[2]}%)`, rgb.join(', ')]) {
        values.append(h('button', { class: 'btn sm mono', type: 'button', text, title: 'Copy', onclick: () => copy(text) }));
      }
      clear(shades);
      for (const t of [0.8, 0.6, 0.4, 0.2]) shades.append(swatch(mix(rgb, [255, 255, 255], t)));
      shades.append(swatch(rgb));
      for (const t of [0.2, 0.4, 0.6, 0.8]) shades.append(swatch(mix(rgb, [0, 0, 0], t)));
    }
    typed.addEventListener('input', () => { const c = parseColor(typed.value); if (c) setColor(c, { fromTyping: true }); });

    function keep(code) {
      if (saved.includes(code)) { toast(code + ' is already kept'); return; }
      saved = [code, ...saved].slice(0, MAX_SAVED);
      store.set('color.saved', saved);
      paintSaved();
    }

    function paintSaved() {
      savedCard.hidden = !saved.length;
      clear(savedRow);
      for (const code of saved) {
        savedRow.append(swatch(parseColor(code), {
          oncontextmenu: (e) => { e.preventDefault(); saved = saved.filter((c) => c !== code); store.set('color.saved', saved); paintSaved(); },
        }));
      }
    }

    /* ---------- picking from a picture ---------- */

    const canvas = h('canvas', { class: 'pick-canvas' });
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const loupe = h('canvas', { class: 'pick-loupe', width: 110, height: 110, hidden: true });
    const lens = loupe.getContext('2d');
    const found = h('div', { class: 'swatches' });
    const pictureCard = h('div', { class: 'card stack', hidden: true },
      h('div', { class: 'muted small', text: 'Click anywhere on the picture to pick that colour.' }),
      h('div', { class: 'pick-stage' }, canvas, loupe),
      h('h2', { text: 'Main colours in this picture' }), found);

    function pixelAt(e) {
      const box = canvas.getBoundingClientRect();
      const x = Math.floor((e.clientX - box.left) / box.width * canvas.width);
      const y = Math.floor((e.clientY - box.top) / box.height * canvas.height);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
      const d = g.getImageData(x, y, 1, 1).data;
      return { x, y, color: [d[0], d[1], d[2]], clear: d[3] === 0, left: e.clientX - box.left, top: e.clientY - box.top, box };
    }

    canvas.addEventListener('pointermove', (e) => {
      const p = pixelAt(e);
      loupe.hidden = !p;
      if (!p) return;
      lens.imageSmoothingEnabled = false;
      lens.fillStyle = '#888';
      lens.fillRect(0, 0, 110, 110);
      lens.drawImage(canvas, p.x - 5, p.y - 5, 11, 11, 0, 0, 110, 110);
      lens.strokeStyle = inkOn(p.color);
      lens.lineWidth = 2;
      lens.strokeRect(50, 50, 10, 10);
      // Keep the magnifier beside the pointer and inside the picture.
      loupe.style.left = (p.left + 130 > p.box.width ? p.left - 126 : p.left + 16) + 'px';
      loupe.style.top = Math.max(0, Math.min(p.box.height - 110, p.top - 55)) + 'px';
    });
    canvas.addEventListener('pointerleave', () => { loupe.hidden = true; });
    canvas.addEventListener('click', (e) => {
      const p = pixelAt(e);
      if (!p) return;
      if (p.clear) { toast('That spot is see-through.'); return; }
      setColor(p.color);
      copy(toHex(p.color));
    });

    async function open(file) {
      if (file.type && !file.type.startsWith('image/')) { toast('That is not a picture.', 'bad'); return; }
      let img;
      try { img = await decodeImage(file); } catch (err) { toast(err.message, 'bad'); return; }
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      g.drawImage(img.source, 0, 0, canvas.width, canvas.height);
      // A small copy is plenty for finding the main colours.
      const s = Math.min(1, 200 / Math.max(img.width, img.height));
      const tiny = h('canvas', { width: Math.max(1, Math.round(img.width * s)), height: Math.max(1, Math.round(img.height * s)) });
      const t = tiny.getContext('2d', { willReadFrequently: true });
      t.imageSmoothingEnabled = false; // real pixels only, no blends from shrinking
      t.drawImage(img.source, 0, 0, tiny.width, tiny.height);
      img.close();
      clear(found);
      for (const c of mainColors(t.getImageData(0, 0, tiny.width, tiny.height).data)) found.append(swatch(c));
      pictureCard.hidden = false;
    }

    document.addEventListener('paste', (e) => {
      if (!root.classList.contains('active')) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); open(file); }
    });

    // Chrome and Edge can pick from any window on the screen.
    const screenBtn = 'EyeDropper' in window ? h('button', {
      class: 'btn primary', type: 'button', text: 'Pick from my screen',
      onclick: async () => {
        try { const r = await new window.EyeDropper().open(); const c = parseColor(r.sRGBHex); setColor(c); copy(toHex(c)); } catch { /* Esc */ }
      },
    }) : null;

    root.append(h('div', { class: 'stack', style: { gap: '20px' } },
      h('div', { class: 'card row', style: { alignItems: 'flex-start', gap: '18px' } }, big,
        h('div', { class: 'stack grow' },
          h('div', { class: 'row' }, screenBtn, wheel, typed, keepBtn),
          values,
          h('div', { class: 'stack', style: { gap: '6px' } }, h('span', { class: 'label', text: 'Lighter and darker' }), shades))),
      savedCard,
      dropzone({ accept: 'image/*', icon: '🎨', title: 'Drop a picture here', hint: 'Or press Ctrl+V to paste a screenshot.', onFiles: ([f]) => open(f) }),
      pictureCard));

    setColor(rgb);
    paintSaved();
  },
};
