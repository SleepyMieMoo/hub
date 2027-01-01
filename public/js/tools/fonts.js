// Fancy Text — turns plain text into Unicode "fonts" you can paste anywhere.
import { h, clear, copy, store, debounce } from '../ui.js';

const cp = String.fromCodePoint;
const isUpper = (c) => c >= 'A' && c <= 'Z';
const isLower = (c) => c >= 'a' && c <= 'z';
const isDigit = (c) => c >= '0' && c <= '9';

/** Build a mapper from code point offsets, with holes filled by `ex`. */
function ranged({ upper, lower, digit, ex = {} }) {
  return (c) => {
    if (ex[c]) return ex[c];
    if (isUpper(c)) return upper ? cp(upper + c.charCodeAt(0) - 65) : c;
    if (isLower(c)) return lower ? cp(lower + c.charCodeAt(0) - 97) : (upper ? cp(upper + c.charCodeAt(0) - 97) : c);
    if (isDigit(c)) return digit ? cp(digit + c.charCodeAt(0) - 48) : c;
    return c;
  };
}

/** Build a mapper from a lookup string pair. */
function table(from, to) {
  const toChars = [...to];
  const map = new Map([...from].map((c, i) => [c, toChars[i]]));
  return (c) => map.get(c) ?? c;
}

const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const az = 'abcdefghijklmnopqrstuvwxyz';
const d09 = '0123456789';

const circledDigits = Object.fromEntries([...d09].map((d, i) => [d, i === 0 ? '⓪' : cp(0x2460 + i - 1)]));
const negCircledDigits = Object.fromEntries([...d09].map((d, i) => [d, i === 0 ? '⓿' : cp(0x2776 + i - 1)]));

const smallCaps = table(az, 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ');
const superscript = table(az + AZ + d09 + '+-=()', 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖᑫʳˢᵗᵘᵛʷˣʸᶻᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾQᴿˢᵀᵁⱽᵂˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾');
const flipped = table(
  az + AZ + d09 + '.,\'"?!()[]{}<>&_',
  'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz' + '∀ꓭƆꓷƎℲ⅁HIſꓘ˥WNOԀΌꓤS⊥∩ΛMX⅄Z' + '0ƖᄅƐㄣϛ9ㄥ86' + '˙\',„¿¡)(][}{><⅋‾');
const leet = table('aAeEiIoOsStT', '443311005577');

const combine = (mark) => (text) => [...text].map((c) => (c === '\n' ? c : c + mark)).join('');

function zalgo(text) {
  const up = [0x030d, 0x030e, 0x0304, 0x0305, 0x033f, 0x0311, 0x0306, 0x0310, 0x0352, 0x0357, 0x0351, 0x0307, 0x0308, 0x030a, 0x0342, 0x0343, 0x0344, 0x034a, 0x034b, 0x034c, 0x0303, 0x0302, 0x030c, 0x0350, 0x0300, 0x0301, 0x030b, 0x030f, 0x0312, 0x0313, 0x0314, 0x033d, 0x0309, 0x0363, 0x0364, 0x0365, 0x0366, 0x0367, 0x0368, 0x0369, 0x036a, 0x036b, 0x036c, 0x036d, 0x036e, 0x036f, 0x033e, 0x035b];
  const down = [0x0316, 0x0317, 0x0318, 0x0319, 0x031c, 0x031d, 0x031e, 0x031f, 0x0320, 0x0324, 0x0325, 0x0326, 0x0329, 0x032a, 0x032b, 0x032c, 0x032d, 0x032e, 0x032f, 0x0330, 0x0331, 0x0332, 0x0333, 0x0339, 0x033a, 0x033b, 0x033c, 0x0345, 0x0347, 0x0348, 0x0349, 0x034d, 0x034e, 0x0353, 0x0354, 0x0355, 0x0356, 0x0359, 0x035a, 0x0323];
  // Seeded so the same text always gives the same result (what you see is what you copy).
  let seed = 2166136261;
  for (const c of text) seed = Math.imul(seed ^ c.codePointAt(0), 16777619);
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const pick = (arr) => cp(arr[Math.floor(rnd() * arr.length)]);
  let out = '';
  for (const c of text) {
    out += c;
    if (/\s/.test(c)) continue;
    for (let i = 0, n = 1 + Math.floor(rnd() * 3); i < n; i++) out += pick(up);
    for (let i = 0, n = 1 + Math.floor(rnd() * 3); i < n; i++) out += pick(down);
  }
  return out;
}

const perChar = (fn) => (text) => [...text.normalize('NFD')].map(fn).join('').normalize('NFC');

const STYLES = [
  { id: 'bold', name: 'Bold', fn: perChar(ranged({ upper: 0x1d400, lower: 0x1d41a, digit: 0x1d7ce })) },
  { id: 'italic', name: 'Italic', fn: perChar(ranged({ upper: 0x1d434, lower: 0x1d44e, ex: { h: 'ℎ' } })) },
  { id: 'bolditalic', name: 'Bold italic', fn: perChar(ranged({ upper: 0x1d468, lower: 0x1d482 })) },
  { id: 'script', name: 'Script', fn: perChar(ranged({ upper: 0x1d49c, lower: 0x1d4b6, ex: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' } })) },
  { id: 'boldscript', name: 'Bold script', fn: perChar(ranged({ upper: 0x1d4d0, lower: 0x1d4ea })) },
  { id: 'fraktur', name: 'Gothic', fn: perChar(ranged({ upper: 0x1d504, lower: 0x1d51e, ex: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' } })) },
  { id: 'boldfraktur', name: 'Bold gothic', fn: perChar(ranged({ upper: 0x1d56c, lower: 0x1d586 })) },
  { id: 'double', name: 'Double-struck', fn: perChar(ranged({ upper: 0x1d538, lower: 0x1d552, digit: 0x1d7d8, ex: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' } })) },
  { id: 'sans', name: 'Sans', fn: perChar(ranged({ upper: 0x1d5a0, lower: 0x1d5ba, digit: 0x1d7e2 })) },
  { id: 'sansbold', name: 'Sans bold', fn: perChar(ranged({ upper: 0x1d5d4, lower: 0x1d5ee, digit: 0x1d7ec })) },
  { id: 'sansitalic', name: 'Sans italic', fn: perChar(ranged({ upper: 0x1d608, lower: 0x1d622 })) },
  { id: 'sansbolditalic', name: 'Sans bold italic', fn: perChar(ranged({ upper: 0x1d63c, lower: 0x1d656 })) },
  { id: 'mono', name: 'Monospace', fn: perChar(ranged({ upper: 0x1d670, lower: 0x1d68a, digit: 0x1d7f6 })) },
  { id: 'wide', name: 'Wide (vaporwave)', fn: (t) => [...t].map((c) => { const n = c.charCodeAt(0); return c === ' ' ? '\u3000' : (c.length === 1 && n > 0x20 && n < 0x7f ? cp(n + 0xfee0) : c); }).join('') },
  { id: 'smallcaps', name: 'Small caps', fn: perChar(smallCaps) },
  { id: 'tiny', name: 'Tiny (superscript)', fn: perChar(superscript) },
  { id: 'circled', name: 'Circled', fn: perChar(ranged({ upper: 0x24b6, lower: 0x24d0, ex: circledDigits })) },
  { id: 'circledneg', name: 'Circled (filled)', fn: perChar(ranged({ upper: 0x1f150, ex: negCircledDigits })) },
  { id: 'squared', name: 'Squared', fn: perChar(ranged({ upper: 0x1f130 })) },
  { id: 'squaredneg', name: 'Squared (filled)', fn: perChar(ranged({ upper: 0x1f170 })) },
  { id: 'paren', name: 'Parenthesized', fn: perChar((c) => (isLower(c) ? cp(0x249c + c.charCodeAt(0) - 97) : isUpper(c) ? cp(0x1f110 + c.charCodeAt(0) - 65) : c >= '1' && c <= '9' ? cp(0x2474 + c.charCodeAt(0) - 49) : c)) },
  { id: 'flip', name: 'Upside down', fn: (t) => [...t.normalize('NFD')].map(flipped).reverse().join('') },
  { id: 'mirror', name: 'Backwards', fn: (t) => [...new Intl.Segmenter().segment(t)].map((s) => s.segment).reverse().join('') },
  { id: 'strike', name: 'Strikethrough', fn: combine('\u0336') },
  { id: 'slash', name: 'Slashed', fn: combine('\u0338') },
  { id: 'underline', name: 'Underline', fn: combine('\u0332') },
  { id: 'dunderline', name: 'Double underline', fn: combine('\u0333') },
  { id: 'spaced', name: 'S p a c e d', fn: (t) => [...t].join(' ') },
  { id: 'mock', name: 'aLtErNaTiNg', fn: (t) => { let i = 0; return [...t].map((c) => (/[a-z]/i.test(c) ? (i++ % 2 ? c.toUpperCase() : c.toLowerCase()) : c)).join(''); } },
  { id: 'leet', name: 'L33t', fn: perChar(leet) },
  { id: 'zalgo', name: 'Glitch (zalgo)', fn: zalgo },
];

const WRAPS = [
  ['None', (t) => t],
  ['꧁༺ … ༻꧂', (t) => `꧁༺ ${t} ༻꧂`],
  ['★彡 … 彡★', (t) => `★彡 ${t} 彡★`],
  ['✧･ﾟ: … :･ﾟ✧', (t) => `✧･ﾟ: ${t} :･ﾟ✧`],
  ['【 … 】', (t) => `【${t}】`],
  ['『 … 』', (t) => `『${t}』`],
  ['《 … 》', (t) => `《 ${t} 》`],
  ['•´¯`•. … .•´¯`•', (t) => `•´¯\`•. ${t} .•´¯\`•`],
  ['ıllıllı … ıllıllı', (t) => `ıllıllı ${t} ıllıllı`],
  ['▁▂▄▆█ … █▆▄▂▁', (t) => `▁ ▂ ▄ ▆ █ ${t} █ ▆ ▄ ▂ ▁`],
  ['⋆｡°✩ … ✩°｡⋆', (t) => `⋆｡°✩ ${t} ✩°｡⋆`],
  ['♡ … ♡', (t) => `♡ ${t} ♡`],
  ['⚔ … ⚔', (t) => `⚔ ${t} ⚔`],
  ['☆ … ☆', (t) => `☆ ${t} ☆`],
];

export default {
  id: 'fonts',
  name: 'Fancy Text',
  icon: '𝓐',
  group: 'Text',
  desc: 'Type once, copy it in any Unicode style.',
  keywords: ['font', 'generator', 'unicode', 'bold', 'italic', 'cursive', 'gothic', 'bubble', 'zalgo', 'nickname', 'bio'],

  mount(root) {
    let favs = new Set(store.get('fonts.favs', []));
    let wrap = store.get('fonts.wrap', 0);
    if (!WRAPS[wrap]) wrap = 0;

    const input = h('textarea', { placeholder: 'Type something…', rows: 2, spellcheck: false, value: store.get('fonts.text', '') });
    const wrapSel = h('select', { onchange: () => { wrap = Number(wrapSel.value); store.set('fonts.wrap', wrap); paint(); } },
      WRAPS.map(([label], i) => h('option', { value: String(i), text: label, selected: i === wrap })));
    const filter = h('input', { type: 'search', placeholder: 'Filter styles…', oninput: () => paint() });
    const list = h('div', { class: 'style-list' });
    const empty = h('p', { class: 'muted', hidden: true, text: 'No style matches that filter.' });

    const save = debounce(() => store.set('fonts.text', input.value), 300);
    input.addEventListener('input', () => { paint(); save(); });

    function toggleFav(id) {
      if (favs.has(id)) favs.delete(id); else favs.add(id);
      store.set('fonts.favs', [...favs]);
      paint();
    }

    function paint() {
      const text = input.value || 'The quick brown fox 123';
      const q = filter.value.trim().toLowerCase();
      const shown = STYLES
        .filter((s) => !q || s.name.toLowerCase().includes(q))
        .sort((a, b) => favs.has(b.id) - favs.has(a.id));
      clear(list);
      empty.hidden = shown.length > 0;
      for (const s of shown) {
        let out;
        try { out = WRAPS[wrap][1](s.fn(text)); } catch { out = text; }
        const star = h('span', {
          class: 'star' + (favs.has(s.id) ? ' on' : ''), role: 'button', tabIndex: 0,
          title: favs.has(s.id) ? 'Unpin' : 'Pin to top', text: favs.has(s.id) ? '★' : '☆',
          onclick: (e) => { e.stopPropagation(); toggleFav(s.id); },
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleFav(s.id); } },
        });
        list.append(h('button', { class: 'style-row', type: 'button', title: 'Click to copy', onclick: () => copy(out, s.name) },
          h('span', { class: 'style-name' }, h('span', { text: s.name }), star),
          h('span', { class: 'style-out', text: out })));
      }
    }

    root.append(h('div', { class: 'stack' },
      input,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: { width: '220px' } }, h('span', { text: 'Wrap with' }), wrapSel),
        h('label', { class: 'field grow' }, h('span', { text: 'Find a style' }), filter)),
      h('p', { class: 'muted small', text: 'Click any style to copy it. ☆ pins a style to the top.' }),
      list, empty));

    paint();
    root.addEventListener('hub:show', () => input.focus());
  },
};
