// Remove Background — an AI model cuts the subject out, entirely on this PC.
// The model and its runtime live in /vendor/bg (installed from Setup).
import { h, clear, toast, store, dropzone, saveBlob, baseName, loadScript, progressBar, HOSTED } from '../ui.js';
import { decodeImage, canvasToBlob, makeCanvas } from './image.js';

const SIZE = 1024; // the model's input size
// The web version fetches the model from its publisher and keeps it in the browser's cache.
const MODEL_URL = 'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx';

async function hostedModel() {
  let cache = null;
  try { cache = await caches.open('hub-bg-model-1'); } catch { /* private mode: just download */ }
  let res = cache && await cache.match(MODEL_URL);
  if (!res) {
    res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error('the model download failed (' + res.status + ')');
    if (cache) { try { await cache.put(MODEL_URL, res.clone()); } catch { /* storage full: fine */ } }
  }
  return new Uint8Array(await res.arrayBuffer());
}
let sessionPromise = null;

function loadSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      if (!HOSTED) {
        const head = await fetch('vendor/bg/model.onnx', { method: 'HEAD' });
        if (!head.ok) throw Object.assign(new Error('missing'), { missing: true });
      }
      await loadScript('vendor/bg/ort.wasm.min.js');
      const ort = window.ort;
      ort.env.wasm.wasmPaths = new URL('../../vendor/bg/', import.meta.url).href;
      // Several cores only work when the page is "cross-origin isolated"; otherwise use one.
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1;
      const session = await ort.InferenceSession.create(HOSTED ? await hostedModel() : 'vendor/bg/model.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { ort, session };
    })().catch((err) => { sessionPromise = null; throw err; });
  }
  return sessionPromise;
}

/** -> a canvas the size of the picture whose alpha channel is the subject mask. */
async function makeMask(img) {
  const { ort, session } = await loadSession();
  const small = makeCanvas(SIZE, SIZE);
  const sc = small.getContext('2d', { willReadFrequently: true });
  sc.drawImage(img.source, 0, 0, SIZE, SIZE);
  const px = sc.getImageData(0, 0, SIZE, SIZE).data;
  const plane = SIZE * SIZE;
  const input = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    input[i] = px[i * 4] / 255 - 0.5;
    input[i + plane] = px[i * 4 + 1] / 255 - 0.5;
    input[i + plane * 2] = px[i * 4 + 2] / 255 - 0.5;
  }
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
  const out = result[session.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < plane; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  const range = hi - lo || 1;
  const maskData = new ImageData(SIZE, SIZE);
  // A gentle curve: faint haze drops to fully clear, near-solid becomes fully solid.
  for (let i = 0; i < plane; i++) {
    const v = ((out[i] - lo) / range - 0.12) / 0.76;
    maskData.data[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, v)) * 255);
  }
  sc.clearRect(0, 0, SIZE, SIZE);
  sc.putImageData(maskData, 0, 0);
  const mask = makeCanvas(img.width, img.height);
  const mc = mask.getContext('2d');
  mc.imageSmoothingQuality = 'high';
  mc.drawImage(small, 0, 0, img.width, img.height);
  return mask;
}

export default {
  id: 'bg',
  name: 'Remove BG',
  icon: '✂️',
  group: 'Convert',
  desc: 'Cut the background out of a picture. Runs on this device.',
  keywords: ['background', 'remove', 'bg', 'cutout', 'transparent', 'png', 'sticker', 'erase', 'removebg'],
  needs: ['bg'],

  mount(root, ctx) {
    let fill = store.get('bg.fill', 'none'); // 'none' = transparent, or a colour
    let color = store.get('bg.color', '#ffffff');
    let current = null; // { name, img, mask }
    let busy = false;

    const note = h('div', { class: 'note warn', hidden: true }, h('div', null,
      h('strong', { text: 'The background remover isn’t installed yet. ' }), 'Add it in ', h('a', { href: '#/setup', text: 'Setup' }), ' — about 60 MB, one click.'));
    const status = h('div', { class: 'stack', hidden: true, style: { gap: '8px' } });
    const view = h('canvas', { style: { maxWidth: '100%', maxHeight: '60vh', borderRadius: '10px', display: 'block',
      backgroundImage: 'repeating-conic-gradient(#8884 0% 25%, transparent 0% 50%)', backgroundSize: '20px 20px' } });
    const stage = h('div', { class: 'card', hidden: true, style: { display: 'grid', placeItems: 'center' } }, view);
    const colorIn = h('input', { type: 'color', value: color, style: { width: '46px', height: '36px', padding: '3px' }, oninput: (e) => { color = e.target.value; store.set('bg.color', color); if (fill !== 'none') paint(); } });
    const fillSel = h('select', { style: { width: '190px' }, onchange: (e) => { fill = e.target.value; store.set('bg.fill', fill); colorIn.hidden = fill === 'none'; paint(); } },
      h('option', { value: 'none', text: 'Transparent background', selected: fill === 'none' }),
      h('option', { value: 'color', text: 'Coloured background', selected: fill !== 'none' }));
    colorIn.hidden = fill === 'none';
    const saveBtn = h('button', { class: 'btn primary', type: 'button', text: 'Save PNG' });
    const copyBtn = h('button', { class: 'btn', type: 'button', text: 'Copy picture' });
    const actions = h('div', { class: 'row', hidden: true }, saveBtn, copyBtn, fillSel, colorIn);

    function compose() {
      const out = makeCanvas(current.img.width, current.img.height);
      const c = out.getContext('2d');
      c.drawImage(current.img.source, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(current.mask, 0, 0);
      if (fill !== 'none') {
        c.globalCompositeOperation = 'destination-over';
        c.fillStyle = color;
        c.fillRect(0, 0, out.width, out.height);
      }
      return out;
    }

    function paint() {
      if (!current) return;
      const out = compose();
      view.width = out.width;
      view.height = out.height;
      view.getContext('2d').drawImage(out, 0, 0);
    }

    function say(text, working) {
      clear(status);
      status.hidden = !text;
      if (!text) return;
      status.append(h('span', { class: 'muted', text }));
      if (working) { const bar = progressBar(); bar.set(null); status.append(bar); }
    }

    async function run(file) {
      if (busy) { toast('Still working on the last picture…'); return; }
      if (file.type && !file.type.startsWith('image/')) { toast('That is not a picture.', 'bad'); return; }
      busy = true;
      note.hidden = true;
      let img = null;
      try {
        say('Opening the picture…', true);
        img = await decodeImage(file);
        if (img.width * img.height > 60_000_000) throw new Error('That picture is too large for the browser.');
        say(sessionPromise ? 'Cutting out the subject…' : HOSTED ? 'Loading the model (about 44 MB the first time, then it is kept)…' : 'Loading the model (first time takes a few seconds)…', true);
        await loadSession();
        say(HOSTED ? 'Cutting out the subject… this can take up to a minute.' : 'Cutting out the subject… this can take 5–20 seconds.', true);
        const mask = await makeMask(img);
        if (current) current.img.close();
        current = { name: file.name, img, mask };
        img = null;
        paint();
        stage.hidden = false;
        actions.hidden = false;
        say('');
      } catch (err) {
        if (img) img.close();
        if (err.missing) { note.hidden = false; say(''); }
        else { console.error(err); say(''); toast('Could not process that picture: ' + err.message, 'bad'); }
      }
      busy = false;
    }

    saveBtn.addEventListener('click', async () => {
      if (!current) return;
      const name = `${baseName(current.name) || 'picture'}-no-bg.png`;
      saveBlob(await canvasToBlob(compose(), 'image/png'), name);
      toast('Saved ' + name);
    });
    copyBtn.addEventListener('click', async () => {
      if (!current) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasToBlob(compose(), 'image/png') })]);
        toast('Copied the picture');
      } catch { toast('Could not copy — use Save PNG instead.', 'bad'); }
    });

    document.addEventListener('paste', (e) => {
      if (!root.classList.contains('active')) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      run(new File([file], file.name && file.name !== 'image.png' ? file.name : 'pasted.png', { type: file.type }));
    });

    root.append(h('div', { class: 'stack' },
      note,
      dropzone({ accept: 'image/*', icon: '✂️', title: 'Drop a picture here', hint: 'Or press Ctrl+V to paste one. The picture never leaves this device.', onFiles: ([file]) => run(file) }),
      status, stage, actions));

    ctx.onStatus((s) => { if (s.online && s.tools && s.tools.bg) note.hidden = s.tools.bg.ok || !!current; });
  },
};
