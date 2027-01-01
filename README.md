# Hub

A personal hub of everyday converter tools, so there is no need to visit converter sites.

**Web version:** https://sleepymiemoo.github.io/hub/

| Tool | Web version | PC version |
|---|---|---|
| Fancy Text (Unicode font styles) | yes | yes |
| Emoji & Symbols lookup | yes | yes |
| Text Tools | yes | yes |
| Images (convert, resize, shrink) | yes | yes |
| Remove BG | yes (slower) | yes |
| PDF (merge, split, rotate, pictures) | yes | yes |
| Image to Text (English) | yes | yes |
| Colour Picker | yes | yes |
| QR Codes (make and read) | yes | yes |
| Audio & Video converter | no | yes (ffmpeg) |
| Compress (video or sound under a size) | no | yes (ffmpeg) |
| Link → MP3/MP4 | no | yes (yt-dlp) |
| Phone Drop (send files to and from a phone) | no | yes |

Everything in the web version runs inside the browser; nothing is uploaded.

## PC version

Needs [Node.js](https://nodejs.org). Double-click `Start Hub.bat`, which opens
`http://localhost:4747`. The Setup page downloads ffmpeg, yt-dlp and the
background-removal model into this folder on request.

To have it always ready, run `Start Hub (background).vbs` at sign-in (for example
from a Task Scheduler task). It starts Hub with no window and does not open the browser.

### Phone Drop and your network

Hub itself only answers this computer. Phone Drop is the one exception: while it is
switched on, a separate small server (`lib/drop.js`, port 4750) answers other devices on
your network at an address with a random code in it. It can only hand over the files you
picked and accept files into `Downloads/Phone Drop`. It closes after 30 minutes without a
transfer. Traffic is plain HTTP, so use it on your home network, not on public Wi-Fi.

## Adding a tool

Copy any file in `public/js/tools/`, give it a new `id`, and add it to
`public/js/tools/registry.js`. Pushing to `main` republishes the web version.

## Third-party pieces

- pdf-lib (MIT) and pdf.js (Apache-2.0) in `public/vendor/`
- onnxruntime-web (MIT) in `public/vendor/bg/`
- tesseract.js, its engine and English data (Apache-2.0) in `public/vendor/ocr/`
- jsQR (Apache-2.0) and qrcode-generator (MIT, Kazuhiko Arase) in `public/vendor/qr/`
- emojibase-data (MIT), reshaped into `public/data/emoji.json`
- RMBG-1.4 background-removal model by BRIA AI, fetched from huggingface.co at
  run time and not included here. It is free for personal, non-commercial use only.
- ffmpeg and yt-dlp are downloaded by the PC version and not included here.
