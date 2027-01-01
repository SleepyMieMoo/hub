// Images — convert, resize and shrink pictures right in the browser (nothing is uploaded).
import { h, clear, toast, store, dropzone, saveBlob, fmtBytes, baseName } from '../ui.js';
import { makeZip } from '../zip.js';

const FORMATS = { png: ['image/png', 'png'], jpeg: ['image/jpeg', 'jpg'], webp: ['image/webp', 'webp'] };

/** Decode any picture the browser can show. -> { source, width, height, close() } */
export async function decodeImage(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    // SVG and a few odd files only decode through an <img>.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const width = img.naturalWidth || 1024, height = img.naturalHeight || 1024;
      return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error('This browser cannot open that picture (HEIC and RAW photos are not supported).');
    }
  }
}

/** An off-screen canvas where the browser has one (it encodes without waiting for the page to be idle). */
export function makeCanvas(width, height) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  return h('canvas', { width, height });
}

export function canvasToBlob(canvas, mime, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: mime, quality });
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the picture.'))), mime, quality));
}

export default {
  id: 'image',
  name: 'Images',
  icon: '🖼️',
  group: 'Convert',
  desc: 'PNG, JPG, WEBP: convert, resize, shrink. Paste works too.',
  keywords: ['png', 'jpg', 'jpeg', 'webp', 'convert', 'resize', 'compress', 'image', 'picture', 'photo', 'screenshot', 'shrink'],

  mount(root) {
    const opts = { format: 'png', quality: 90, resize: 'none', size: 1280, percent: 50, bg: '#ffffff', ...store.get('image.opts', {}) };
    const items = [];
    const grid = h('div', { class: 'preview-grid' });
    const optionBox = h('div', { class: 'cols' });
    const goBtn = h('button', { class: 'btn primary', type: 'button', text: 'Convert', disabled: true });
    const clearBtn = h('button', { class: 'btn ghost', type: 'button', text: 'Clear', hidden: true });
    const summary = h('span', { class: 'muted small grow' });

    const save = () => store.set('image.opts', opts);

    function paintOptions() {
      clear(optionBox);
      const field = (label, control) => h('label', { class: 'field' }, h('span', { text: label }), control);
      const sel = (key, options) => h('select', { onchange: (e) => { opts[key] = e.target.value; save(); paintOptions(); paintButtons(); } },
        options.map(([v, label]) => h('option', { value: v, text: label, selected: v === String(opts[key]) })));
      optionBox.append(field('Format', sel('format', [['png', 'PNG (sharp, keeps transparency)'], ['jpeg', 'JPG (small, for photos)'], ['webp', 'WEBP (smallest)']])));
      if (opts.format !== 'png') {
        const label = h('span', { text: `Quality · ${opts.quality}%` });
        optionBox.append(h('label', { class: 'field' }, label,
          h('input', { type: 'range', min: 10, max: 100, step: 5, value: opts.quality, oninput: (e) => { opts.quality = Number(e.target.value); label.textContent = `Quality · ${opts.quality}%`; save(); } })));
      }
      optionBox.append(field('Resize', sel('resize', [['none', 'Keep size'], ['max', 'Fit inside… (px)'], ['percent', 'Scale by… (%)']])));
      if (opts.resize === 'max') {
        optionBox.append(field('Longest side (px)', h('input', { type: 'number', min: 16, max: 16000, value: opts.size, oninput: (e) => { opts.size = Number(e.target.value) || 1280; save(); } })));
      } else if (opts.resize === 'percent') {
        optionBox.append(field('Scale (%)', h('input', { type: 'number', min: 1, max: 400, value: opts.percent, oninput: (e) => { opts.percent = Number(e.target.value) || 50; save(); } })));
      }
      if (opts.format === 'jpeg') {
        optionBox.append(field('Fill see-through areas', h('input', { type: 'color', value: opts.bg, style: { height: '38px', padding: '3px', width: '100%' }, oninput: (e) => { opts.bg = e.target.value; save(); } })));
      }
    }

    function paintButtons() {
      const ext = FORMATS[opts.format][1].toUpperCase();
      goBtn.disabled = !items.length;
      goBtn.textContent = items.length > 1 ? `Convert ${items.length} to ${ext} (zip)` : `Convert to ${ext}`;
      clearBtn.hidden = !items.length;
      if (!items.length) summary.textContent = '';
    }

    function add(file) {
      if (file.type && !file.type.startsWith('image/')) { toast(`${file.name} is not a picture.`, 'bad'); return; }
      const url = URL.createObjectURL(file);
      const cap = h('div', { class: 'cap', text: fmtBytes(file.size) });
      const item = { file, url, cap };
      item.el = h('div', { class: 'preview' },
        h('img', { src: url, alt: '', onload: (e) => { item.dims = `${e.target.naturalWidth}×${e.target.naturalHeight}`; cap.textContent = `${item.dims} · ${fmtBytes(file.size)}`; } }),
        h('div', { class: 'cap', text: file.name, title: file.name }),
        cap,
        h('button', { class: 'icon-btn x', type: 'button', title: 'Remove', text: '✕', onclick: () => { items.splice(items.indexOf(item), 1); item.el.remove(); URL.revokeObjectURL(url); paintButtons(); } }));
      items.push(item);
      grid.append(item.el);
      paintButtons();
    }

    async function convertOne(item) {
      const [mime, ext] = FORMATS[opts.format];
      const img = await decodeImage(item.file);
      try {
        let scale = 1;
        if (opts.resize === 'max') scale = Math.min(1, Math.max(16, opts.size) / Math.max(img.width, img.height));
        else if (opts.resize === 'percent') scale = Math.max(1, Math.min(400, opts.percent)) / 100;
        const w = Math.max(1, Math.round(img.width * scale)), hgt = Math.max(1, Math.round(img.height * scale));
        if (w * hgt > 120_000_000) throw new Error('That would be too large to build in the browser.');
        const canvas = makeCanvas(w, hgt);
        const c = canvas.getContext('2d');
        if (opts.format === 'jpeg') { c.fillStyle = opts.bg; c.fillRect(0, 0, w, hgt); }
        c.imageSmoothingQuality = 'high';
        c.drawImage(img.source, 0, 0, w, hgt);
        const blob = await canvasToBlob(canvas, mime, opts.quality / 100);
        if (blob.type !== mime) throw new Error(`This browser cannot save ${ext.toUpperCase()} files.`);
        return { name: `${baseName(item.file.name) || 'image'}.${ext}`, data: blob, dims: `${w}×${hgt}` };
      } finally { img.close(); }
    }

    async function convertAll() {
      goBtn.disabled = true;
      const results = [];
      let before = 0, after = 0, failed = 0;
      for (const item of items) {
        try {
          const out = await convertOne(item);
          results.push(out);
          before += item.file.size;
          after += out.data.size;
          item.cap.textContent = `${out.dims} · ${fmtBytes(item.file.size)} → ${fmtBytes(out.data.size)}`;
        } catch (err) {
          failed++;
          item.cap.textContent = err.message;
          item.cap.title = err.message;
        }
      }
      paintButtons();
      if (!results.length) { toast('None of those pictures could be converted.', 'bad'); return; }
      if (results.length === 1) saveBlob(results[0].data, results[0].name);
      else saveBlob(await makeZip(results), 'images.zip');
      const change = before ? Math.round((1 - after / before) * 100) : 0;
      summary.textContent = `${fmtBytes(before)} → ${fmtBytes(after)}` + (change > 0 ? ` (${change}% smaller)` : change < 0 ? ` (${-change}% bigger)` : '') + (failed ? ` · ${failed} failed` : '');
      toast(results.length === 1 ? 'Saved ' + results[0].name : `Saved ${results.length} pictures as images.zip`);
    }

    goBtn.addEventListener('click', convertAll);
    clearBtn.addEventListener('click', () => { for (const item of items.splice(0)) { item.el.remove(); URL.revokeObjectURL(item.url); } paintButtons(); });

    // Ctrl+V a screenshot straight onto the page.
    document.addEventListener('paste', (e) => {
      if (!root.classList.contains('active')) return;
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      files.forEach((f) => add(f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}.png`, { type: f.type })));
    });

    root.append(h('div', { class: 'stack' },
      dropzone({ multiple: true, accept: 'image/*', icon: '🖼️', title: 'Drop pictures here', hint: 'Or press Ctrl+V to paste a screenshot. Everything happens in this tab — nothing is uploaded.', onFiles: (files) => files.forEach(add) }),
      h('div', { class: 'card' }, optionBox),
      grid,
      h('div', { class: 'row' }, goBtn, clearBtn, summary)));

    paintOptions();
    paintButtons();
  },
};
