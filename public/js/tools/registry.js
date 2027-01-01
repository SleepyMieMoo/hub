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
import setup from './setup.js';
import { HOSTED } from '../ui.js';

// The converter and the link downloader need the helper on your PC, so the web version leaves them out.
export const tools = HOSTED ? [fonts, emoji, text, image, bg, pdf, setup] : [fonts, emoji, text, media, grab, image, bg, pdf, setup];
