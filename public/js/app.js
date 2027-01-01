// Hub shell: sidebar, page switching, quick switcher, helper status.
import { h, clear, store, api, toast, HOSTED } from './ui.js';
import { tools } from './tools/registry.js';

const $ = (id) => document.getElementById(id);
const byId = new Map(tools.map((t) => [t.id, t]));
const mounted = new Map(); // id -> page element (tools stay alive when you switch away)
let current = null;

/* ---------- helper status (shared with tools through ctx) ---------- */

let status = { online: false, checked: false };
const statusListeners = new Set();

async function refreshStatus() {
  if (HOSTED) {
    // Web version: the browser-only helpers ship with the site, nothing to ask.
    status = { online: true, checked: true, hosted: true, tools: { pdf: { ok: true }, emoji: { ok: true }, bg: { ok: true } } };
  } else try {
    status = { ...(await api.get('/api/status')), online: true, checked: true };
  } catch {
    status = { online: false, checked: true };
  }
  for (const fn of statusListeners) { try { fn(status); } catch (e) { console.error(e); } }
  return status;
}

const ctx = {
  get status() { return status; },
  refreshStatus,
  onStatus(fn) { statusListeners.add(fn); if (status.checked) fn(status); return () => statusListeners.delete(fn); },
  go(id) { location.hash = '#/' + id; },
  /** True when every helper a tool needs is present. */
  has(...names) { return status.online && names.every((n) => status.tools && status.tools[n] && status.tools[n].ok); },
};

/* ---------- sidebar ---------- */

function buildNav() {
  const nav = clear($('nav'));
  let group = null;
  tools.forEach((tool, i) => {
    if (tool.group !== group) {
      group = tool.group;
      nav.append(h('h3', { class: 'nav-group', text: group }));
    }
    nav.append(h('a', { class: 'nav-item', href: '#/' + tool.id, dataset: { id: tool.id }, title: tool.desc },
      h('span', { class: 'nav-ico', text: tool.icon }),
      h('span', { class: 'nav-name', text: tool.name }),
      h('span', { class: 'nav-warn', dataset: { warn: tool.id }, hidden: true, title: 'Needs a helper that is not set up yet', text: '●' }),
      i < 9 ? h('kbd', { class: 'nav-key', text: 'Alt ' + (i + 1) }) : null));
  });
}

function paintStatus(s) {
  const dot = $('helperDot'), text = $('helperText');
  const t = s.tools || {};
  const missing = ['ffmpeg', 'ytdlp'].filter((n) => !(t[n] && t[n].ok));
  if (s.hosted) { dot.className = 'dot good'; text.textContent = 'Web version'; }
  else if (!s.online) { dot.className = 'dot bad'; text.textContent = 'Helper offline'; }
  else if (missing.length) { dot.className = 'dot warn'; text.textContent = 'Setup: ' + missing.length + ' helper' + (missing.length > 1 ? 's' : '') + ' missing'; }
  else { dot.className = 'dot good'; text.textContent = 'All set'; }

  for (const tool of tools) {
    const mark = document.querySelector(`[data-warn="${tool.id}"]`);
    if (mark) mark.hidden = !(tool.needs && tool.needs.length) || ctx.has(...tool.needs);
  }
}

/* ---------- pages ---------- */

function show(id) {
  const tool = byId.get(id) || byId.get(store.get('last', tools[0].id)) || tools[0];
  if (current === tool.id) return;
  current = tool.id;
  store.set('last', tool.id);

  if (!mounted.has(tool.id)) {
    const page = h('section', { class: 'page', dataset: { page: tool.id } });
    $('pages').append(page);
    mounted.set(tool.id, page);
    try {
      tool.mount(page, ctx);
    } catch (err) {
      console.error(err);
      page.append(h('div', { class: 'note bad' }, 'This tool failed to load: ' + err.message));
    }
  }
  for (const [pid, page] of mounted) page.classList.toggle('active', pid === tool.id);
  for (const a of document.querySelectorAll('.nav-item')) a.classList.toggle('active', a.dataset.id === tool.id);

  $('pageTitle').textContent = tool.name;
  $('pageDesc').textContent = tool.desc || '';
  document.title = tool.name + ' · Hub';
  $('side').classList.remove('open');
  $('main').scrollTop = 0;
  mounted.get(tool.id).dispatchEvent(new CustomEvent('hub:show'));
}

function route() {
  const id = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if (!byId.has(id)) {
    const fallback = byId.has(store.get('last')) ? store.get('last') : tools[0].id;
    history.replaceState(null, '', '#/' + fallback);
    show(fallback);
    return;
  }
  show(id);
}

/* ---------- quick switcher (Ctrl+K) ---------- */

let paletteSel = 0;
let paletteItems = [];

function matches(tool, q) {
  if (!q) return true;
  const hay = [tool.name, tool.desc, ...(tool.keywords || [])].join(' ').toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

function paintPalette() {
  const q = $('paletteInput').value.trim().toLowerCase();
  paletteItems = tools.filter((t) => matches(t, q));
  paletteSel = Math.min(paletteSel, Math.max(0, paletteItems.length - 1));
  const list = clear($('paletteList'));
  if (!paletteItems.length) { list.append(h('div', { class: 'palette-item muted', text: 'No tool matches that.' })); return; }
  paletteItems.forEach((tool, i) => {
    list.append(h('div', {
      class: 'palette-item' + (i === paletteSel ? ' sel' : ''),
      onclick: () => choose(i),
      onmousemove: () => { if (paletteSel !== i) { paletteSel = i; paintPalette(); } },
    },
      h('span', { class: 'nav-ico', text: tool.icon }),
      h('span', { text: tool.name }),
      h('span', { class: 'muted', text: tool.desc || '' })));
  });
  list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

function openPalette() {
  $('palette').hidden = false;
  $('paletteInput').value = '';
  paletteSel = 0;
  paintPalette();
  $('paletteInput').focus();
}
function closePalette() { $('palette').hidden = true; }
function choose(i) {
  const tool = paletteItems[i];
  if (!tool) return;
  closePalette();
  ctx.go(tool.id);
}

/* ---------- wiring ---------- */

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('hub.theme', theme); } catch { /* ignore */ }
}

function init() {
  buildNav();
  ctx.onStatus(paintStatus);

  $('themeBtn').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
  $('jumpBtn').addEventListener('click', openPalette);
  $('menuBtn').addEventListener('click', () => $('side').classList.toggle('open'));
  $('palette').addEventListener('mousedown', (e) => { if (e.target === $('palette')) closePalette(); });
  $('paletteInput').addEventListener('input', () => { paletteSel = 0; paintPalette(); });
  $('paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteSel = (paletteSel + 1) % Math.max(1, paletteItems.length); paintPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteSel = (paletteSel - 1 + paletteItems.length) % Math.max(1, paletteItems.length); paintPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(paletteSel); }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if ($('palette').hidden) openPalette(); else closePalette();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
      const tool = tools[Number(e.key) - 1];
      if (tool) { e.preventDefault(); ctx.go(tool.id); }
    }
  });

  window.addEventListener('hashchange', route);
  route();

  refreshStatus();
  // Re-check when you come back to the tab (e.g. after starting the helper).
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStatus(); });
  window.addEventListener('unhandledrejection', (e) => {
    console.error(e.reason);
    if (e.reason && e.reason.message) toast(e.reason.message, 'bad');
  });
}

init();
