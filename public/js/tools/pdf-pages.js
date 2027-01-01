// PDF → "Pages" mode: pick pages from one PDF, then extract, remove, rotate,
// split or export them as pictures.
import { h, clear, toast, dropzone, saveBlob, fmtBytes, baseName } from '../ui.js';
import { makeZip } from '../zip.js';
import { canvasToBlob, makeCanvas } from './image.js';

/** "1-3, 7, 10-" -> Set of zero-based page indexes, or null if it does not parse. */
export function parseRange(text, count) {
  const set = new Set();
  for (const part of String(text).split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)?(?:(-)(\d+)?)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return null;
    let a = m[1] ? Number(m[1]) : 1;
    let b = m[2] ? (m[3] ? Number(m[3]) : count) : a;
    if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(count, b); i++) set.add(i - 1);
  }
  return set;
}

/** Set of zero-based indexes -> "1-3, 7, 10-12" */
export function formatRange(set) {
  const nums = [...set].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i] + 1}-${nums[j] + 1}` : String(nums[i] + 1));
    i = j;
  }
  return out.join(', ');
}

export function mountPages(root, { PDFLib, pdfjs }) {
  let bytes = null, name = '', doc = null, count = 0;
  let selected = new Set();
  let turns = [];
  let lastClicked = null;
  let cards = [];
  let observer = null;
  let renderChain = Promise.resolve();
  let loadSeq = 0;

  const drop = dropzone({ accept: 'application/pdf,.pdf', icon: '📄', title: 'Drop a PDF here', hint: 'It opens in this tab only — nothing is uploaded.', onFiles: ([file]) => open(file) });
  const work = h('div', { class: 'stack', hidden: true });
  const title = h('div', { class: 'item-title' });
  const sub = h('div', { class: 'item-sub' });
  const rangeIn = h('input', { type: 'text', placeholder: 'Pages, e.g. 1-3, 7, 10-', spellcheck: false });
  const grid = h('div', { class: 'preview-grid' });
  const selNote = h('span', { class: 'muted small' });
  const imgFormat = h('select', { style: { width: '90px' } }, h('option', { value: 'png', text: 'PNG' }), h('option', { value: 'jpeg', text: 'JPG' }));
  const imgScale = h('select', { style: { width: '130px' } },
    h('option', { value: '1.5', text: 'Normal' }), h('option', { value: '2.5', text: 'Sharp', selected: true }), h('option', { value: '4', text: 'Very sharp' }));
  const busyNote = h('span', { class: 'muted small' });

  const base = () => baseName(name) || 'document';
  const pdfBlob = (data) => new Blob([data], { type: 'application/pdf' });
  const targets = () => (selected.size ? [...selected].sort((a, b) => a - b) : [...Array(count).keys()]);

  function paintSelection() {
    cards.forEach((card, i) => card.classList.toggle('sel', selected.has(i)));
    selNote.textContent = selected.size ? `${selected.size} of ${count} selected` : `Nothing selected — actions apply to all ${count} pages`;
    extractBtn.disabled = removeBtn.disabled = !selected.size || selected.size === count;
    saveBtn.hidden = !turns.some(Boolean);
  }

  function setSelection(set, fromInput) {
    selected = set;
    if (!fromInput) rangeIn.value = formatRange(selected);
    paintSelection();
  }

  function clickPage(i, shift) {
    const next = new Set(selected);
    if (shift && lastClicked != null) {
      const [a, b] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
      for (let k = a; k <= b; k++) next.add(k);
    } else if (next.has(i)) next.delete(i); else next.add(i);
    lastClicked = i;
    setSelection(next);
  }

  function renderThumb(i) {
    const card = cards[i];
    if (!card || card.dataset.done) return;
    card.dataset.done = '1';
    const mine = doc;
    renderChain = renderChain.then(async () => {
      if (doc !== mine) return;
      const page = await mine.getPage(i + 1);
      const flat = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, (170 / flat.width) * (window.devicePixelRatio || 1)) });
      const canvas = card.querySelector('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    }).catch((err) => console.warn('thumbnail', i + 1, err));
  }

  function buildGrid() {
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { renderThumb(Number(e.target.dataset.index)); observer.unobserve(e.target); }
    }, { rootMargin: '300px' });
    clear(grid);
    cards = [];
    for (let i = 0; i < count; i++) {
      const card = h('div', { class: 'preview', role: 'button', tabIndex: 0, dataset: { index: String(i) }, title: 'Click to select · Shift+click for a range',
        onclick: (e) => clickPage(i, e.shiftKey),
        onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); clickPage(i, e.shiftKey); } } },
        h('canvas', { style: { transition: 'transform .15s' } }),
        h('div', { class: 'cap', text: 'Page ' + (i + 1) }));
      cards.push(card);
      grid.append(card);
      observer.observe(card);
    }
  }

  async function open(file) {
    const seq = ++loadSeq;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      // pdf.js takes ownership of the buffer it is given, so hand it a copy.
      const loaded = await pdfjs.getDocument({ data: data.slice() }).promise;
      if (seq !== loadSeq) { loaded.destroy(); return; }
      if (doc) doc.destroy();
      doc = loaded; bytes = data; name = file.name; count = doc.numPages;
      turns = new Array(count).fill(0);
      lastClicked = null;
      title.textContent = name;
      sub.textContent = `${count} page${count === 1 ? '' : 's'} · ${fmtBytes(file.size)}`;
      drop.hidden = true;
      work.hidden = false;
      buildGrid();
      setSelection(new Set());
    } catch (err) {
      const locked = err && err.name === 'PasswordException';
      toast(locked ? 'That PDF is password-protected. Unlock it first.' : 'Could not open that PDF.', 'bad');
      if (!locked) console.error(err);
    }
  }

  /** Copy the given pages (with any pending rotation) into a new PDF. */
  async function build(indexes, src) {
    src = src || await PDFLib.PDFDocument.load(bytes);
    const out = await PDFLib.PDFDocument.create();
    const pages = await out.copyPages(src, indexes);
    pages.forEach((page, k) => {
      const turn = turns[indexes[k]];
      if (turn) page.setRotation(PDFLib.degrees((((page.getRotation().angle + turn) % 360) + 360) % 360));
      out.addPage(page);
    });
    return out.save();
  }

  async function guarded(label, fn) {
    busyNote.textContent = label;
    for (const b of work.querySelectorAll('button')) b.dataset.was = b.disabled ? '1' : '', b.disabled = true;
    try { await fn(); }
    catch (err) {
      console.error(err);
      toast(/encrypt/i.test(err.message) ? 'That PDF is protected and cannot be edited.' : 'That did not work: ' + err.message, 'bad');
    } finally {
      for (const b of work.querySelectorAll('button')) b.disabled = b.dataset.was === '1';
      busyNote.textContent = '';
      paintSelection();
    }
  }

  function rotate(delta) {
    for (const i of targets()) {
      turns[i] = (turns[i] + delta + 360) % 360;
      const canvas = cards[i].querySelector('canvas');
      canvas.style.transform = turns[i] ? `rotate(${turns[i]}deg) scale(${turns[i] % 180 ? 0.72 : 1})` : '';
    }
    paintSelection();
  }

  const extractBtn = h('button', { class: 'btn primary', type: 'button', text: 'Extract selected', onclick: () => guarded('Building PDF…', async () => {
    saveBlob(pdfBlob(await build(targets())), `${base()}-pages-${formatRange(selected).replace(/,\s*/g, '_')}.pdf`.slice(-120));
    toast('Saved the selected pages');
  }) });
  const removeBtn = h('button', { class: 'btn', type: 'button', text: 'Remove selected', onclick: () => guarded('Building PDF…', async () => {
    saveBlob(pdfBlob(await build([...Array(count).keys()].filter((i) => !selected.has(i)))), `${base()}-trimmed.pdf`);
    toast('Saved without the selected pages');
  }) });
  const saveBtn = h('button', { class: 'btn primary', type: 'button', text: 'Save rotated PDF', hidden: true, onclick: () => guarded('Building PDF…', async () => {
    saveBlob(pdfBlob(await build([...Array(count).keys()])), `${base()}-rotated.pdf`);
    toast('Saved the rotated PDF');
  }) });
  const splitBtn = h('button', { class: 'btn', type: 'button', text: 'Split into single pages', onclick: () => guarded('Splitting…', async () => {
    const src = await PDFLib.PDFDocument.load(bytes);
    const files = [];
    const pad = String(count).length;
    for (const i of targets()) files.push({ name: `${base()}-page-${String(i + 1).padStart(pad, '0')}.pdf`, data: await build([i], src) });
    if (files.length === 1) saveBlob(pdfBlob(files[0].data), files[0].name);
    else saveBlob(await makeZip(files), `${base()}-pages.zip`);
    toast(`Saved ${files.length} page${files.length === 1 ? '' : 's'}`);
  }) });
  const imagesBtn = h('button', { class: 'btn', type: 'button', text: 'Save as pictures', onclick: () => guarded('Drawing pages…', async () => {
    const mime = imgFormat.value === 'jpeg' ? 'image/jpeg' : 'image/png';
    const ext = imgFormat.value === 'jpeg' ? 'jpg' : 'png';
    const files = [];
    const pad = String(count).length;
    const list = targets();
    for (const [n, i] of list.entries()) {
      busyNote.textContent = `Drawing page ${n + 1} of ${list.length}…`;
      const page = await doc.getPage(i + 1);
      let viewport = page.getViewport({ scale: Number(imgScale.value), rotation: (page.rotate + turns[i]) % 360 });
      // Keep huge pages inside what a canvas can hold.
      const limit = 12000 / Math.max(viewport.width, viewport.height);
      if (limit < 1) viewport = page.getViewport({ scale: Number(imgScale.value) * limit, rotation: (page.rotate + turns[i]) % 360 });
      const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const c = canvas.getContext('2d');
      c.fillStyle = '#fff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      // "print" intent draws straight through, so it keeps going when this tab is in the background.
      await page.render({ canvasContext: c, viewport, intent: 'print' }).promise;
      files.push({ name: `${base()}-page-${String(i + 1).padStart(pad, '0')}.${ext}`, data: await canvasToBlob(canvas, mime, 0.92) });
    }
    if (files.length === 1) saveBlob(files[0].data, files[0].name);
    else saveBlob(await makeZip(files), `${base()}-pictures.zip`);
    toast(`Saved ${files.length} picture${files.length === 1 ? '' : 's'}`);
  }) });

  rangeIn.addEventListener('input', () => {
    const set = parseRange(rangeIn.value, count);
    rangeIn.style.borderColor = set ? '' : 'var(--bad)';
    if (set) setSelection(set, true);
  });

  work.append(
    h('div', { class: 'item' },
      h('div', { class: 'item-main' }, title, sub),
      h('button', { class: 'btn sm', type: 'button', text: 'Open another PDF', onclick: () => { work.hidden = true; drop.hidden = false; } })),
    h('div', { class: 'row' },
      h('div', { class: 'grow' }, rangeIn),
      h('button', { class: 'btn sm', type: 'button', text: 'All', onclick: () => setSelection(new Set(Array(count).keys())) }),
      h('button', { class: 'btn sm', type: 'button', text: 'None', onclick: () => setSelection(new Set()) }),
      h('button', { class: 'btn sm', type: 'button', text: '⟲ Left', title: 'Rotate left', onclick: () => rotate(-90) }),
      h('button', { class: 'btn sm', type: 'button', text: '⟳ Right', title: 'Rotate right', onclick: () => rotate(90) })),
    selNote,
    grid,
    h('div', { class: 'row' }, extractBtn, removeBtn, saveBtn, splitBtn),
    h('div', { class: 'row' }, imagesBtn, imgFormat, imgScale, busyNote));

  root.append(drop, work);
}
