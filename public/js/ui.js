// Shared helpers used by the shell and every tool.

/** Tiny element builder: h('div', { class: 'x', onclick: fn }, 'text', childNode, [more]) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid == null || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* ---------- toasts & clipboard ---------- */

export function toast(message, kind) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: 'toast' + (kind ? ' ' + kind : ''), text: message });
  box.append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 5000 : 1800);
}

export async function copy(text, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for when the page isn't focused or the clipboard API is blocked.
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    if (!ok) { toast('Could not copy — select it and press Ctrl+C', 'bad'); return false; }
  }
  const shown = label ?? (text.length > 28 ? text.slice(0, 28) + '…' : text);
  toast('Copied ' + shown);
  return true;
}

/* ---------- formatting ---------- */

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return (i === 0 ? n : n.toFixed(n >= 100 ? 0 : 1)) + ' ' + units[i];
}

export function fmtDur(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '';
  sec = Math.round(sec);
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const p = (x) => String(x).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

/** "1:23", "83", "0:01:23.5" -> seconds (or null if blank / not a time). */
export function parseTime(str) {
  str = String(str ?? '').trim();
  if (!str) return null;
  if (!/^\d+(\.\d+)?(:\d{1,2}(\.\d+)?){0,2}$/.test(str)) return NaN;
  return str.split(':').reduce((acc, part) => acc * 60 + parseFloat(part), 0);
}

export function baseName(name) { return name.replace(/\.[^.\\/]+$/, ''); }
export function extOf(name) { const m = /\.([^.\\/]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }

export function debounce(fn, ms = 150) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* ---------- small persistent store ---------- */

export const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem('hub.' + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('hub.' + key, JSON.stringify(value)); } catch { /* private mode etc. */ }
  },
};

/* ---------- widgets ---------- */

/** Segmented control. options: [{ value, label }] or plain strings. */
export function seg(options, value, onChange) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const el = h('div', { class: 'seg', role: 'tablist' });
  const paint = () => {
    for (const b of el.children) b.classList.toggle('on', b.dataset.value === String(el.value));
  };
  el.value = value;
  for (const o of opts) {
    el.append(h('button', {
      type: 'button', text: o.label, title: o.title, dataset: { value: String(o.value) },
      onclick: () => { if (el.value === o.value) return; el.value = o.value; paint(); onChange?.(o.value); },
    }));
  }
  el.set = (v) => { el.value = v; paint(); };
  paint();
  return el;
}

/** Click-or-drop file picker. */
export function dropzone({ accept = '', multiple = false, icon = '📂', title, hint, onFiles }) {
  const input = h('input', { type: 'file', accept, multiple, hidden: true });
  const el = h('div', { class: 'drop', tabIndex: 0, role: 'button' },
    h('div', { class: 'drop-ico', text: icon }),
    h('div', null, h('strong', { text: title || (multiple ? 'Drop files here' : 'Drop a file here') }), ' or click to choose'),
    hint ? h('div', { class: 'small', text: hint }) : null,
    input);
  const give = (list) => {
    const files = [...list];
    if (files.length) onFiles(multiple ? files : [files[0]]);
  };
  el.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { give(input.files); input.value = ''; });
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); give(e.dataTransfer.files); });
  return el;
}

export function progressBar() {
  const fill = h('i');
  const el = h('div', { class: 'bar' }, fill);
  el.set = (fraction) => {
    if (fraction == null) { el.classList.add('busy'); return; }
    el.classList.remove('busy');
    fill.style.width = Math.max(0, Math.min(1, fraction)) * 100 + '%';
  };
  return el;
}

/** Trigger a browser download for a Blob. */
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Load a classic <script> once (used for the optional vendored libraries). */
const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = h('script', { src });
      s.onload = () => resolve();
      s.onerror = () => { loaded.delete(src); s.remove(); reject(new Error('Could not load ' + src)); };
      document.head.append(s);
    }));
  }
  return loaded.get(src);
}

/**
 * True on the web version (GitHub Pages): there is no local helper there, so only
 * the tools that run fully in the browser are shown. Add ?web to test it locally.
 */
export const HOSTED = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || new URLSearchParams(location.search).has('web');

/* ---------- talking to the local helper ---------- */

class ApiError extends Error {
  constructor(message, extra) { super(message); Object.assign(this, extra); }
}

async function request(path, init) {
  let res;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('The Hub helper is not running. Start it with “Start Hub”.', { offline: true });
  }
  const isJson = (res.headers.get('content-type') || '').includes('json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status})`, { status: res.status, data });
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, json) => request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub': '1' },
    body: JSON.stringify(json ?? {}),
  }),
  /** Send a file's raw bytes with upload progress. Returns the parsed JSON reply. */
  upload(path, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', path);
      xhr.setRequestHeader('x-hub', '1');
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
      xhr.onerror = () => reject(new ApiError('The Hub helper is not running. Start it with “Start Hub”.', { offline: true }));
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* not json */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new ApiError((data && data.error) || `Upload failed (${xhr.status})`, { status: xhr.status }));
      };
      xhr.send(file);
    });
  },
};

/** Poll a helper job until it finishes. onUpdate gets every snapshot. */
export async function watchJob(id, onUpdate, { interval = 400 } = {}) {
  for (;;) {
    const job = await api.get('/api/jobs/' + encodeURIComponent(id));
    onUpdate?.(job);
    if (job.state !== 'running' && job.state !== 'queued') return job;
    await new Promise((r) => setTimeout(r, interval));
  }
}
