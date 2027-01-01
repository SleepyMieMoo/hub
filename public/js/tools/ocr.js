// Image to Text — reads the words in a screenshot or photo, entirely in the browser.
import { h, copy, toast, dropzone, saveBlob, baseName, loadScript, progressBar } from '../ui.js';
import { decodeImage, makeCanvas, canvasToBlob } from './image.js';

const HOME = new URL('../../vendor/ocr/', import.meta.url).href;
let workerPromise = null;
let onProgress = () => {};

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript('vendor/ocr/tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: HOME + 'worker.min.js',
        corePath: HOME + 'tesseract-core-simd-lstm.wasm.js',
        langPath: HOME.replace(/\/$/, ''),
        workerBlobURL: false,
        logger: (m) => onProgress(m),
        errorHandler: (e) => console.error(e),
      });
    })().catch((err) => { workerPromise = null; throw err instanceof Error ? err : new Error(String(err)); });
  }
  return workerPromise;
}

/** Make the picture easy to read: big enough, grey, and dark text on a light background. */
export async function prepare(img) {
  const longest = Math.max(img.width, img.height);
  // Screen text is small; the reader wants letters about 30 pixels tall.
  const scale = longest > 3600 ? 3600 / longest : longest < 1400 ? Math.min(3, 2800 / longest) : longest < 2200 ? 1.6 : 1;
  const w = Math.max(1, Math.round(img.width * scale)), hh = Math.max(1, Math.round(img.height * scale));
  const c = makeCanvas(w, hh);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, hh);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img.source, 0, 0, w, hh);
  const data = g.getImageData(0, 0, w, hh), px = data.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = v;
    sum += v;
  }
  if (sum / (px.length / 4) < 115) for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255 - px[i]; // dark mode
  g.putImageData(data, 0, 0);
  return canvasToBlob(c, 'image/png');
}

/** Turn wrapped lines back into paragraphs; blank lines still split them. */
export const joinLines = (text) => text.split(/\n\s*\n/).map((p) => p.replace(/(\p{Ll})-\n(?=\p{Ll})/gu, '$1').replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('\n\n');

export default {
  id: 'ocr',
  name: 'Image to Text',
  icon: '🔎',
  group: 'Convert',
  desc: 'Copy the words out of a screenshot or photo. English.',
  keywords: ['ocr', 'text', 'read', 'scan', 'screenshot', 'extract', 'copy text', 'image to text', 'photo'],

  mount(root) {
    let busy = false, raw = '', name = 'text', shownUrl = null;

    const status = h('span', { class: 'muted' });
    const bar = progressBar();
    const working = h('div', { class: 'stack', hidden: true, style: { gap: '8px' } }, status, bar);
    const picture = h('img', { alt: 'The picture being read', style: { maxWidth: '100%', maxHeight: '46vh', borderRadius: '10px', display: 'block', margin: '0 auto' } });
    const out = h('textarea', { style: { minHeight: '220px' }, spellcheck: false });
    const join = h('input', { type: 'checkbox', onchange: () => show() });
    const note = h('span', { class: 'muted small' });
    const result = h('div', { class: 'stack', hidden: true }, out,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', text: 'Copy text', onclick: () => copy(out.value, 'the text') }),
        h('button', { class: 'btn', type: 'button', text: 'Save .txt', onclick: () => { saveBlob(new Blob([out.value], { type: 'text/plain' }), name + '.txt'); toast('Saved ' + name + '.txt'); } }),
        h('label', { class: 'check' }, join, 'Join broken lines'),
        note));
    const pictureCard = h('div', { class: 'card', hidden: true }, picture);

    function show() { out.value = join.checked ? joinLines(raw) : raw; }

    async function read(file) {
      if (busy) { toast('Still reading the last picture…'); return; }
      if (file.type && !file.type.startsWith('image/')) { toast('That is not a picture.', 'bad'); return; }
      busy = true;
      result.hidden = true;
      working.hidden = false;
      status.textContent = 'Opening the picture…';
      bar.set(null);
      let img = null;
      try {
        img = await decodeImage(file);
        if (shownUrl) URL.revokeObjectURL(shownUrl);
        picture.src = shownUrl = URL.createObjectURL(file);
        pictureCard.hidden = false;
        const ready = await prepare(img);
        onProgress = (m) => {
          const reading = m.status === 'recognizing text';
          status.textContent = reading ? `Reading… ${Math.round(m.progress * 100)}%` : 'Getting the reader ready (first time only)…';
          bar.set(reading ? m.progress : null);
        };
        const worker = await getWorker();
        const { data } = await worker.recognize(ready);
        raw = data.text.replace(/[ \t]+\n/g, '\n').trim();
        name = baseName(file.name) || 'text';
        if (!raw) { toast('No words found in that picture.', 'bad'); }
        else {
          show();
          note.textContent = data.confidence < 70 ? 'The picture was hard to read, so check this for mistakes.' : 'Give it a quick check for mistakes.';
          result.hidden = false;
        }
      } catch (err) {
        console.error(err);
        toast('Could not read that picture: ' + (err.message || err), 'bad');
      }
      if (img) img.close();
      working.hidden = true;
      busy = false;
    }

    document.addEventListener('paste', (e) => {
      if (!root.classList.contains('active')) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); read(file); }
    });

    root.append(h('div', { class: 'stack' },
      dropzone({ accept: 'image/*', icon: '🔎', title: 'Drop a screenshot or photo', hint: 'Or press Ctrl+V to paste one. Works best with printed or on-screen English, not handwriting.', onFiles: ([f]) => read(f) }),
      working, result, pictureCard));
  },
};
