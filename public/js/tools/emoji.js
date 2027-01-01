// Emoji & Symbols — search, click to copy.
import { h, clear, copy, store, seg, debounce } from '../ui.js';
import { SYMBOLS, KAOMOJI } from './emoji-extras.js';

const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const TONE_NAMES = ['Default', 'Light', 'Medium-light', 'Medium', 'Medium-dark', 'Dark'];
const MAX_RECENT = 32;

let dataPromise = null;
/** Loads /data/emoji.json once: { groups: [name], emoji: [{ e, n, k, g, s? }] } */
function loadEmoji() {
  if (!dataPromise) {
    dataPromise = fetch('data/emoji.json').then((r) => {
      if (!r.ok) throw new Error('missing');
      return r.json();
    }).then((d) => {
      for (const item of d.emoji) item.hay = (item.n + ' ' + (item.k || '')).toLowerCase();
      return d;
    }).catch((err) => { dataPromise = null; throw err; });
  }
  return dataPromise;
}

/** Rank: name starts with query > a name word starts with it > anywhere in name > keywords. */
function score(item, words) {
  let total = 0;
  for (const w of words) {
    const name = item.n.toLowerCase();
    if (name === w) total += 100;
    else if ((' ' + name + ' ').replace(/[:,]/g, ' ').includes(' ' + w + ' ')) total += 70;
    else if (name.startsWith(w)) total += 60;
    else if (name.includes(' ' + w)) total += 40;
    else if (name.includes(w)) total += 25;
    else if (item.hay.includes(w)) total += 10;
    else return 0;
  }
  return total;
}

export default {
  id: 'emoji',
  name: 'Emoji & Symbols',
  icon: '😀',
  group: 'Text',
  desc: 'Search emoji, symbols and kaomoji. Click to copy.',
  keywords: ['emoji', 'lookup', 'picker', 'symbol', 'arrow', 'kaomoji', 'emoticon', 'invisible character', 'blank', 'copy paste'],

  mount(root, ctx) {
    let tab = store.get('emoji.tab', 'emoji');
    let tone = store.get('emoji.tone', 0);
    let recent = store.get('emoji.recent', []);
    let group = -1; // -1 = all
    let data = null;

    const search = h('input', { type: 'search', placeholder: 'Search…  e.g. laugh, heart, arrow, shrug', spellcheck: false });
    const tabs = seg([
      { value: 'emoji', label: 'Emoji' },
      { value: 'symbols', label: 'Symbols' },
      { value: 'kaomoji', label: 'Kaomoji' },
    ], tab, (v) => { tab = v; store.set('emoji.tab', v); paint(); search.focus(); });

    const toneBar = h('div', { class: 'seg', title: 'Skin tone' }, TONES.map((t, i) => h('button', {
      type: 'button', class: 'tone-btn' + (i === tone ? ' on' : ''), text: t, title: TONE_NAMES[i] + ' skin tone',
      onclick: () => {
        tone = i; store.set('emoji.tone', i);
        [...toneBar.children].forEach((b, j) => b.classList.toggle('on', j === i));
        paint();
      },
    })));

    const groupBar = h('div', { class: 'row', style: { gap: '6px' } });
    const body = h('div', { class: 'stack' });
    const peekBig = h('span', { class: 'big' });
    const peekName = h('div', { class: 'item-title' });
    const peekSub = h('div', { class: 'item-sub mono' });
    const peek = h('div', { class: 'emoji-peek' }, peekBig, h('div', { class: 'item-main' }, peekName, peekSub));

    const withTone = (item) => (tone > 0 && item.s && item.s[tone - 1]) || item.e;
    const codes = (str) => [...str].map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');

    function setPeek(char, name) {
      peekBig.textContent = char || '';
      peekName.textContent = name || 'Hover or focus something to see its name';
      peekSub.textContent = char ? codes(char) : '';
    }

    function pick(char, label) {
      copy(char, label && char.trim() === '' ? label : undefined);
      if (tab === 'kaomoji') return;
      recent = [char, ...recent.filter((c) => c !== char)].slice(0, MAX_RECENT);
      store.set('emoji.recent', recent);
    }

    function button(char, name, cls) {
      // Invisible characters need a visible stand-in on the button.
      const invisible = char.trim() === '' || char === '\u200b' || char === '\u3164';
      return h('button', {
        type: 'button', class: 'emoji-btn' + (cls ? ' ' + cls : ''), title: name,
        text: invisible ? '␣' : char, 'aria-label': name,
        onclick: () => pick(char, name.split(' ').slice(0, 2).join(' ')),
        onmouseenter: () => setPeek(invisible ? '␣' : char, name),
        onfocus: () => setPeek(invisible ? '␣' : char, name),
      });
    }

    function section(title, nodes, gridClass = 'emoji-grid') {
      return h('div', { class: 'stack', style: { gap: '8px' } },
        title ? h('h3', { text: title }) : null,
        h('div', { class: gridClass }, nodes));
    }

    function paintGroups() {
      clear(groupBar);
      if (tab !== 'emoji' || !data) return;
      const add = (label, value) => groupBar.append(h('button', {
        type: 'button', class: 'btn sm' + (group === value ? ' primary' : ''), text: label,
        onclick: () => { group = value; paint(); },
      }));
      add('All', -1);
      data.groups.forEach((name, i) => add(name, i));
    }

    function paintEmoji(words) {
      if (!data) {
        body.append(h('div', { class: 'note warn' }, h('div', null,
          h('strong', { text: 'Emoji data isn’t installed yet. ' }),
          'Open ', h('a', { href: '#/setup', text: 'Setup' }), ' and install “Emoji data” (one small file). Symbols and Kaomoji work right now.')));
        return;
      }
      if (words.length) {
        const hits = data.emoji.map((item) => [score(item, words), item]).filter(([s]) => s > 0)
          .sort((a, b) => b[0] - a[0]).slice(0, 400).map(([, item]) => item);
        if (!hits.length) { body.append(h('p', { class: 'muted', text: 'No emoji matches that. Try a simpler word.' })); return; }
        body.append(section(`${hits.length}${hits.length === 400 ? '+' : ''} matches`, hits.map((it) => button(withTone(it), it.n))));
        return;
      }
      if (group === -1 && recent.length) {
        body.append(section('Recently copied', recent.map((c) => button(c, data.byChar.get(c) || 'Recently copied'))));
      }
      data.groups.forEach((name, gi) => {
        if (group !== -1 && group !== gi) return;
        const items = data.emoji.filter((it) => it.g === gi);
        if (items.length) body.append(section(name, items.map((it) => button(withTone(it), it.n))));
      });
    }

    function paintSymbols(words) {
      const hit = (s) => words.every((w) => (s.n + ' ' + s.g).toLowerCase().includes(w));
      const list = SYMBOLS.filter(hit);
      if (!list.length) { body.append(h('p', { class: 'muted', text: 'No symbol matches that.' })); return; }
      const groups = [...new Set(list.map((s) => s.g))];
      for (const g of groups) body.append(section(g, list.filter((s) => s.g === g).map((s) => button(s.c, s.n, 'sym'))));
    }

    function paintKaomoji(words) {
      const list = KAOMOJI.filter((k) => words.every((w) => k.n.includes(w) || k.c.toLowerCase().includes(w)));
      if (!list.length) { body.append(h('p', { class: 'muted', text: 'No kaomoji matches that.' })); return; }
      body.append(section('', list.map((k) => button(k.c, k.n, 'wide')), 'kao-grid'));
    }

    function paint() {
      const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      toneBar.hidden = tab !== 'emoji';
      paintGroups();
      groupBar.hidden = tab !== 'emoji' || !data || words.length > 0;
      clear(body);
      if (tab === 'emoji') paintEmoji(words);
      else if (tab === 'symbols') paintSymbols(words);
      else paintKaomoji(words);
    }

    async function load() {
      try {
        data = await loadEmoji();
        data.byChar = new Map();
        for (const it of data.emoji) {
          data.byChar.set(it.e, it.n);
          if (it.s) for (const v of it.s) data.byChar.set(v, it.n);
        }
      } catch { data = null; }
      paint();
    }

    search.addEventListener('input', debounce(paint, 90));
    search.addEventListener('keydown', (e) => {
      // Enter copies the first result.
      if (e.key === 'Enter') body.querySelector('.emoji-btn')?.click();
    });

    root.append(h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, search), tabs, toneBar),
      groupBar, body, peek));

    setPeek('', '');
    paint();
    load();
    root.addEventListener('hub:show', () => { search.focus(); if (!data) load(); });
    // Pick the data up as soon as Setup installs it.
    ctx.onStatus(() => { if (!data) load(); });
  },
};
