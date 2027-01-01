// PDF — merge, pick pages, rotate, split, pictures ↔ PDF. Runs in the browser
// with two open-source libraries that Setup installs into /vendor.
import { h, clear, toast, seg, dropzone, saveBlob, fmtBytes, loadScript, store } from '../ui.js';
import { mountPages } from './pdf-pages.js';
import { decodeImage, canvasToBlob, makeCanvas } from './image.js';

let libsPromise = null;
let attempt = 0;
function loadLibs() {
  if (!libsPromise) {
    libsPromise = (async () => {
      attempt++;
      await loadScript('vendor/pdf-lib.min.js');
      if (!window.PDFLib) throw new Error('pdf-lib did not load');
      // The query string lets a retry work after Setup installs the files.
      const pdfjs = await import(`../../vendor/pdf.min.mjs?try=${attempt}`);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdf.worker.min.mjs', import.meta.url).href;
      return { PDFLib: window.PDFLib, pdfjs };
    })().catch((err) => { libsPromise = null; throw err; });
  }
  return libsPromise;
}

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

/** A list of files you can reorder with ↑ ↓ and remove. */
function orderedList(onChange) {
  const el = h('div', { class: 'list' });
  const items = [];
  function paint() {
    clear(el);
    items.forEach((item, i) => {
      el.append(h('div', { class: 'item' },
        item.thumb ? h('img', { class: 'thumb', src: item.thumb, alt: '', style: { width: '54px' } }) : h('span', { class: 'chip', text: String(i + 1) }),
        h('div', { class: 'item-main' },
          h('div', { class: 'item-title', text: item.name, title: item.name }),
          h('div', { class: 'item-sub', style: item.error ? { color: 'var(--bad)' } : null, text: item.error || item.detail || '' })),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move up', text: '↑', disabled: i === 0, onclick: () => { items.splice(i - 1, 0, items.splice(i, 1)[0]); paint(); } }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move down', text: '↓', disabled: i === items.length - 1, onclick: () => { items.splice(i + 1, 0, items.splice(i, 1)[0]); paint(); } }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Remove', text: '✕', onclick: () => { const [gone] = items.splice(i, 1); if (gone.thumb) URL.revokeObjectURL(gone.thumb); paint(); } })));
    });
    onChange(items);
  }
  return { el, items, paint };
}

function mountMerge(root, { PDFLib }) {
  const goBtn = h('button', { class: 'btn primary', type: 'button', text: 'Merge', disabled: true });
  const note = h('span', { class: 'muted small grow' });
  const list = orderedList((items) => {
    const good = items.filter((i) => !i.error);
    goBtn.disabled = good.length < 2;
    goBtn.textContent = good.length >= 2 ? `Merge ${good.length} PDFs` : 'Merge';
    const pages = good.reduce((n, i) => n + (i.pages || 0), 0);
    note.textContent = good.length ? `${pages} pages in total · top of the list comes first` : '';
  });

  async function add(file) {
    const item = { name: file.name, detail: 'Reading…' };
    list.items.push(item);
    list.paint();
    try {
      item.bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await PDFLib.PDFDocument.load(item.bytes);
      item.pages = doc.getPageCount();
      item.detail = `${item.pages} page${item.pages === 1 ? '' : 's'} · ${fmtBytes(file.size)}`;
    } catch (err) {
      item.error = /encrypt/i.test(err.message) ? 'Password-protected — unlock it first.' : 'Not a PDF this tool can read.';
    }
    list.paint();
  }

  goBtn.addEventListener('click', async () => {
    goBtn.disabled = true;
    goBtn.textContent = 'Merging…';
    try {
      const out = await PDFLib.PDFDocument.create();
      for (const item of list.items.filter((i) => !i.error)) {
        const src = await PDFLib.PDFDocument.load(item.bytes);
        for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
      }
      saveBlob(new Blob([await out.save()], { type: 'application/pdf' }), 'merged.pdf');
      toast('Saved merged.pdf');
    } catch (err) {
      console.error(err);
      toast('Merging failed: ' + err.message, 'bad');
    }
    list.paint();
  });

  root.append(
    dropzone({ multiple: true, accept: 'application/pdf,.pdf', icon: '📚', title: 'Drop PDFs here', hint: 'Add two or more, put them in order, merge.', onFiles: (files) => files.forEach(add) }),
    list.el,
    h('div', { class: 'row' }, goBtn, note));
}

function mountImages(root, { PDFLib }) {
  const opts = { page: 'fit', margin: 0, ...store.get('pdf.img', {}) };
  const goBtn = h('button', { class: 'btn primary', type: 'button', text: 'Make PDF', disabled: true });
  const list = orderedList((items) => {
    goBtn.disabled = !items.length;
    goBtn.textContent = items.length > 1 ? `Make a ${items.length}-page PDF` : 'Make PDF';
  });
  const sel = (key, options) => h('select', { onchange: (e) => { opts[key] = isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value); store.set('pdf.img', opts); } },
    options.map(([v, label]) => h('option', { value: String(v), text: label, selected: String(v) === String(opts[key]) })));

  function add(file) {
    if (file.type && !file.type.startsWith('image/')) { toast(`${file.name} is not a picture.`, 'bad'); return; }
    list.items.push({ name: file.name, file, thumb: URL.createObjectURL(file), detail: fmtBytes(file.size) });
    list.paint();
  }

  /** Embed a picture, re-encoding through a canvas when pdf-lib cannot take it directly. */
  async function embed(doc, file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      if (file.type === 'image/jpeg') return await doc.embedJpg(bytes);
      if (file.type === 'image/png') return await doc.embedPng(bytes);
    } catch { /* fall through to the canvas route */ }
    const img = await decodeImage(file);
    try {
      const canvas = makeCanvas(img.width, img.height);
      canvas.getContext('2d').drawImage(img.source, 0, 0);
      return await doc.embedPng(new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer()));
    } finally { img.close(); }
  }

  goBtn.addEventListener('click', async () => {
    goBtn.disabled = true;
    goBtn.textContent = 'Building…';
    try {
      const doc = await PDFLib.PDFDocument.create();
      for (const item of list.items) {
        const img = await embed(doc, item.file);
        let pw, ph;
        if (opts.page === 'fit') { pw = img.width * 0.75 + opts.margin * 2; ph = img.height * 0.75 + opts.margin * 2; }
        else {
          [pw, ph] = PAGE_SIZES[opts.page];
          if (img.width > img.height) [pw, ph] = [ph, pw]; // landscape pictures get a landscape page
        }
        const page = doc.addPage([pw, ph]);
        const scale = Math.min((pw - opts.margin * 2) / img.width, (ph - opts.margin * 2) / img.height);
        const w = img.width * scale, hgt = img.height * scale;
        page.drawImage(img, { x: (pw - w) / 2, y: (ph - hgt) / 2, width: w, height: hgt });
      }
      saveBlob(new Blob([await doc.save()], { type: 'application/pdf' }), 'pictures.pdf');
      toast('Saved pictures.pdf');
    } catch (err) {
      console.error(err);
      toast('Could not build the PDF: ' + err.message, 'bad');
    }
    list.paint();
  });

  root.append(
    dropzone({ multiple: true, accept: 'image/*', icon: '🖼️', title: 'Drop pictures here', hint: 'Each picture becomes one page, in list order.', onFiles: (files) => files.forEach(add) }),
    h('div', { class: 'cols' },
      h('label', { class: 'field' }, h('span', { text: 'Page size' }), sel('page', [['fit', 'Same as the picture'], ['a4', 'A4'], ['letter', 'US Letter']])),
      h('label', { class: 'field' }, h('span', { text: 'Margin' }), sel('margin', [[0, 'None'], [24, 'Small'], [48, 'Large']]))),
    list.el,
    h('div', { class: 'row' }, goBtn));
}

export default {
  id: 'pdf',
  name: 'PDF',
  icon: '📄',
  group: 'Convert',
  desc: 'Merge, split, rotate, pull out pages, pictures ↔ PDF.',
  keywords: ['pdf', 'merge', 'combine', 'split', 'extract', 'rotate', 'pages', 'jpg to pdf', 'pdf to jpg', 'pdf to png', 'image to pdf'],
  needs: ['pdf'],

  mount(root, ctx) {
    let mode = store.get('pdf.mode', 'merge');
    let built = false;
    let loading = false;
    const note = h('div', { class: 'note warn', hidden: true }, h('div', null,
      h('strong', { text: 'The PDF engine isn’t installed yet. ' }), 'Add it in ', h('a', { href: '#/setup', text: 'Setup' }), ' — it’s about 2 MB, one click.'));
    const panes = { merge: h('div', { class: 'stack' }), pages: h('div', { class: 'stack' }), images: h('div', { class: 'stack' }) };
    const show = () => { for (const [key, el] of Object.entries(panes)) el.hidden = key !== mode; };
    const tabs = seg([{ value: 'merge', label: 'Merge' }, { value: 'pages', label: 'Pages: extract · rotate · split · to pictures' }, { value: 'images', label: 'Pictures → PDF' }],
      mode, (v) => { mode = v; store.set('pdf.mode', v); show(); });
    const body = h('div', { class: 'stack', hidden: true }, tabs, panes.merge, panes.pages, panes.images);

    async function ensure() {
      if (built || loading) return;
      loading = true;
      try {
        const libs = await loadLibs();
        mountMerge(panes.merge, libs);
        mountPages(panes.pages, libs);
        mountImages(panes.images, libs);
        built = true;
        note.hidden = true;
        body.hidden = false;
        show();
      } catch {
        note.hidden = false;
      }
      loading = false;
    }

    root.append(h('div', { class: 'stack' }, note, body));
    ensure();
    root.addEventListener('hub:show', ensure);
    ctx.onStatus((s) => { if (!built && s.tools && s.tools.pdf && s.tools.pdf.ok) ensure(); });
  },
};
