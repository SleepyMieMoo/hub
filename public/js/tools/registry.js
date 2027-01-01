// The list of tools, in sidebar order.
//
// To add a tool: copy any file in this folder, give it a new `id`, import it here
// and put it in the array. It shows up in the sidebar, in Ctrl+K and gets an
// Alt+number shortcut automatically (first nine).
import fonts from './fonts.js';
import emoji from './emoji.js';
import media from './media.js';
import grab from './grab.js';
import image from './image.js';
import pdf from './pdf.js';
import bg from './bg.js';
import text from './text.js';
import compress from './compress.js';
import ocr from './ocr.js';
import color from './color.js';
import qr from './qr.js';
import drop from './drop.js';
import setup from './setup.js';
import { HOSTED } from '../ui.js';

// These need the helper on your PC, so the web version leaves them out.
const PC_ONLY = [media, grab, compress, drop];

// New tools go at the end of their group, so the Alt+number shortcuts you know stay put.
const all = [fonts, emoji, text, media, grab, image, bg, pdf, compress, ocr, color, qr, drop, setup];
export const tools = HOSTED ? all.filter((t) => !PC_ONLY.includes(t)) : all;
