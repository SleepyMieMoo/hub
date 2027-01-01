// Built-in symbol and kaomoji lists for the Emoji & Symbols tool.
// Format: "# Group" starts a group, every other line is "<symbol><space><name and search words>".

const SYMBOL_TEXT = `
# Handy
ㅤ invisible character blank empty name hangul filler
​ zero width space invisible blank
  wide space ideographic blank
• bullet dot
· middle dot interpunct
… ellipsis dots
— em dash long
– en dash
° degree
™ trademark tm
© copyright
® registered
§ section
¶ paragraph pilcrow
† dagger
‡ double dagger
№ numero number
‽ interrobang
¿ inverted question
¡ inverted exclamation
« left guillemet quote
» right guillemet quote
“ left double quote curly
” right double quote curly
‘ left single quote curly
’ right single quote apostrophe curly
# Checks & crosses
✓ check mark tick
✔ heavy check mark tick
☑ checked box ballot
☐ empty box ballot unchecked
✗ cross x ballot
✘ heavy cross x
✕ multiplication x cross
☒ crossed box ballot
# Arrows
→ right arrow
← left arrow
↑ up arrow
↓ down arrow
↔ left right arrow
↕ up down arrow
↗ up right arrow north east
↘ down right arrow south east
↙ down left arrow south west
↖ up left arrow north west
⇒ right double arrow implies
⇐ left double arrow
⇔ left right double arrow iff
⇑ up double arrow
⇓ down double arrow
➜ heavy right arrow
➔ right arrow heavy wide
➤ right arrowhead
➥ curved arrow down right
↩ return arrow hook left
↪ hook arrow right
↻ clockwise arrow refresh redo
↺ counterclockwise arrow undo
⟵ long left arrow
⟶ long right arrow
▶ play right triangle
◀ left triangle
▲ up triangle
▼ down triangle
► right pointer
◄ left pointer
» double right angle chevron
› right angle chevron
# Stars & shapes
★ black star
☆ white star outline
✦ four point star sparkle
✧ white four point star sparkle
✩ outlined star
✪ circled star
✯ pinwheel star
✰ shadowed star
⋆ small star
✿ flower
❀ flower outline
❁ flower
✽ asterisk heavy teardrop
❄ snowflake
☀ sun
☁ cloud
☂ umbrella
☾ moon crescent
☽ moon crescent first quarter
● black circle
○ white circle
◉ fisheye circle
◎ bullseye circle
◆ black diamond
◇ white diamond
■ black square
□ white square
▪ small black square
▫ small white square
▰ parallelogram bar filled
▱ parallelogram bar empty
█ full block
▓ dark shade block
▒ medium shade block
░ light shade block
# Hearts & music
♥ black heart suit
♡ white heart outline
❤ heavy heart
❥ rotated heart bullet
❣ heart exclamation
♪ eighth note music
♫ beamed notes music
♬ beamed sixteenth notes music
♩ quarter note music
♭ flat music
♯ sharp music
# Math
× times multiply
÷ divide
± plus minus
≠ not equal
≈ approximately almost equal
≤ less than or equal
≥ greater than or equal
∞ infinity
√ square root
∑ sum sigma
∏ product pi
∫ integral
∂ partial derivative
∆ delta increment
π pi
µ micro mu
Ω omega ohm
α alpha
β beta
γ gamma
θ theta
λ lambda
σ sigma
φ phi
∈ element of
∉ not element of
∩ intersection
∪ union
⊂ subset
∅ empty set
∴ therefore
∀ for all
∃ exists
¬ not
‰ per mille
½ one half fraction
⅓ one third fraction
¼ one quarter fraction
¾ three quarters fraction
² superscript two squared
³ superscript three cubed
# Money
€ euro
£ pound sterling
¥ yen yuan
¢ cent
₹ rupee
₩ won
₽ ruble
₿ bitcoin
₺ lira
₱ peso
฿ baht
# Lines & boxes
─ box horizontal line
│ box vertical line
┌ box corner top left
┐ box corner top right
└ box corner bottom left
┘ box corner bottom right
├ box tee left
┤ box tee right
┬ box tee top
┴ box tee bottom
┼ box cross
═ double horizontal line
║ double vertical line
╔ double corner top left
╗ double corner top right
╚ double corner bottom left
╝ double corner bottom right
━ heavy horizontal line
┃ heavy vertical line
╭ rounded corner top left
╮ rounded corner top right
╰ rounded corner bottom left
╯ rounded corner bottom right
# Misc
☺ smiling face classic
☹ frowning face classic
☠ skull crossbones
☢ radioactive
☣ biohazard
☮ peace
☯ yin yang
♻ recycle
⚠ warning
⚡ lightning high voltage
⚔ crossed swords
⚙ gear
⚓ anchor
✈ airplane
✉ envelope mail
✂ scissors
✎ pencil
☎ telephone
⌘ command key mac
⌥ option key mac
⇧ shift key
⏎ return enter key
⌫ backspace delete key
♔ king chess white
♕ queen chess white
♚ king chess black
♛ queen chess black
♠ spade suit
♣ club suit
♦ diamond suit
♂ male sign
♀ female sign
`;

const KAOMOJI_TEXT = `
¯\\_(ツ)_/¯ shrug idk whatever
( ͡° ͜ʖ ͡°) lenny smirk
ಠ_ಠ disapproval stare look
(╯°□°)╯︵ ┻━┻ table flip angry rage
┬─┬ノ( º _ ºノ) table put back calm
(ノಠ益ಠ)ノ彡┻━┻ table flip rage angry
(•_•) ( •_•)>⌐■-■ (⌐■_■) sunglasses deal with it cool
(⌐■_■) sunglasses cool
ʕ•ᴥ•ʔ bear cute
ʕっ•ᴥ•ʔっ bear hug
(づ｡◕‿‿◕｡)づ hug cute
(づ￣ ³￣)づ kiss hug
(｡♥‿♥｡) love heart eyes
(♡˙︶˙♡) love happy
(◕‿◕) happy smile
(＾▽＾) happy smile joy
(≧◡≦) happy excited
ヽ(´▽\`)/ happy yay cheer
٩(◕‿◕｡)۶ happy yay cheer
(ノ◕ヮ◕)ノ*:･ﾟ✧ magic sparkle yay
☆*:.｡.o(≧▽≦)o.｡.:*☆ excited sparkle yay
♪~ ᕕ(ᐛ)ᕗ walk happy music
(｡･ω･｡) cute uwu
(´｡• ᵕ •｡\`) cute shy blush
(⁄ ⁄•⁄ω⁄•⁄ ⁄) blush shy embarrassed
(¬‿¬) smirk sly
(ʘ‿ʘ) wide eyes smile creepy
(눈_눈) unamused stare
(；一_一) unamused sigh
(－‸ლ) facepalm
(ಥ﹏ಥ) cry sad tears
(╥﹏╥) cry sad tears
(｡•́︿•̀｡) sad pout
(っ˘̩╭╮˘̩)っ sad hug
(ง'̀-'́)ง fight angry determined
(҂\`з´) angry mad
ლ(ಠ益ಠლ) why angry rage
(☞ﾟヮﾟ)☞ point right finger guns
☜(ﾟヮﾟ☜) point left finger guns
(•̀ᴗ•́)و determined yes fist
(￣▽￣)ノ wave hi hello
(＾-＾)ノ wave bye hi
(°o°) surprised shocked wow
(⊙_⊙) shocked stare surprised
(＠_＠) dizzy confused
(・_・ヾ confused scratch head
(￣ω￣;) awkward sweat
(－_－) zzZ sleep tired
(=^･ω･^=) cat
ฅ^•ﻌ•^ฅ cat paws
(ᵔᴥᵔ) dog cute
<(￣︶￣)> proud smug
┐(￣ヘ￣)┌ shrug whatever
(╯︵╰,) sad down
UwU uwu cute
OwO owo surprised
^_^ happy smile
>_< frustrated ugh
T_T cry sad
o_O confused what
`;

function parse(text, withGroups) {
  const out = [];
  let group = '';
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    if (withGroups && raw.startsWith('# ')) { group = raw.slice(2).trim(); continue; }
    out.push({ group, raw });
  }
  return out;
}

/** [{ c: symbol, n: name+keywords, g: group }] */
export const SYMBOLS = parse(SYMBOL_TEXT, true).map(({ group, raw }) => {
  // The symbol is the first code point (it may itself be a space-like character).
  const first = String.fromCodePoint(raw.codePointAt(0));
  return { c: first, n: raw.slice(first.length).trim(), g: group };
});

/** [{ c: kaomoji, n: keywords }] — keywords are the trailing lowercase ASCII words. */
export const KAOMOJI = parse(KAOMOJI_TEXT, false).map(({ raw }) => {
  const m = /^(.*?)((?:\s+[a-z]+)+)$/.exec(raw);
  return m ? { c: m[1].trim(), n: m[2].trim() } : { c: raw.trim(), n: '' };
});
