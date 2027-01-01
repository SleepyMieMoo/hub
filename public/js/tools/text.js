// Text Tools — counts and quick clean-ups for whatever you paste in.
import { h, copy, store, debounce } from '../ui.js';

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-_/([{"'“‘])(\p{L})/gu, (m, pre, ch) => pre + ch.toUpperCase());
const sentenceCase = (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (m, pre, ch) => pre + ch.toUpperCase());
const lines = (s) => s.split(/\r?\n/);

const ACTIONS = [
  ['UPPERCASE', (s) => s.toUpperCase()],
  ['lowercase', (s) => s.toLowerCase()],
  ['Title Case', titleCase],
  ['Sentence case', sentenceCase],
  ['Trim extra spaces', (s) => lines(s).map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()],
  ['Join lines', (s) => lines(s).map((l) => l.trim()).filter(Boolean).join(' ')],
  ['Sort lines A→Z', (s) => lines(s).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })).join('\n')],
  ['Remove duplicate lines', (s) => [...new Set(lines(s))].join('\n')],
  ['Remove empty lines', (s) => lines(s).filter((l) => l.trim()).join('\n')],
  ['Reverse lines', (s) => lines(s).reverse().join('\n')],
  ['Shuffle lines', (s) => { const a = lines(s); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.join('\n'); }],
  ['Number lines', (s) => lines(s).map((l, i) => `${i + 1}. ${l}`).join('\n')],
];

export default {
  id: 'text',
  name: 'Text Tools',
  icon: '🔤',
  group: 'Text',
  desc: 'Count words and fix up pasted text.',
  keywords: ['word count', 'character count', 'uppercase', 'lowercase', 'title case', 'sort lines', 'duplicates', 'trim', 'case converter'],

  mount(root) {
    const area = h('textarea', { rows: 10, placeholder: 'Paste or type text here…', spellcheck: false, value: store.get('text.value', '') });
    const stats = h('div', { class: 'row', style: { gap: '8px' } });
    let undo = null;
    const undoBtn = h('button', { class: 'btn ghost', type: 'button', text: 'Undo', disabled: true, onclick: () => { if (undo != null) { area.value = undo; undo = null; undoBtn.disabled = true; changed(); } } });

    const persist = debounce(() => store.set('text.value', area.value.length < 200000 ? area.value : ''), 400);

    function paintStats() {
      const text = area.value;
      const chars = [...new Intl.Segmenter().segment(text)].length;
      const words = (text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
      const lineCount = text ? lines(text).length : 0;
      const minutes = words / 220;
      const read = !words ? '0 min' : minutes < 1 ? 'under 1 min' : Math.round(minutes) + ' min';
      stats.replaceChildren(...[
        ['Characters', chars], ['Without spaces', [...text.replace(/\s/g, '')].length], ['Words', words], ['Lines', lineCount], ['Reading time', read],
      ].map(([label, value]) => h('span', { class: 'chip' }, label + ' ', h('strong', { style: { color: 'var(--text)' }, text: String(value) }))));
    }

    function changed() { paintStats(); persist(); }
    area.addEventListener('input', changed);

    root.append(h('div', { class: 'stack' },
      area,
      stats,
      h('div', { class: 'row', style: { gap: '8px' } },
        ACTIONS.map(([label, fn]) => h('button', {
          class: 'btn sm', type: 'button', text: label,
          onclick: () => { undo = area.value; undoBtn.disabled = false; area.value = fn(area.value); changed(); },
        }))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', text: 'Copy text', onclick: () => area.value && copy(area.value, 'text') }),
        undoBtn,
        h('button', { class: 'btn ghost', type: 'button', text: 'Clear', onclick: () => { undo = area.value; undoBtn.disabled = false; area.value = ''; changed(); area.focus(); } }))));

    paintStats();
    root.addEventListener('hub:show', () => area.focus());
  },
};
