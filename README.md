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
| Audio & Video converter | no | yes (ffmpeg) |
| Link → MP3/MP4 | no | yes (yt-dlp) |

Everything in the web version runs inside the browser; nothing is uploaded.

## PC version

Needs [Node.js](https://nodejs.org). Double-click `Start Hub.bat`, which opens
`http://localhost:4747`. The Setup page downloads ffmpeg, yt-dlp and the
background-removal model into this folder on request.

To have it always ready, run `Start Hub (background).vbs` at sign-in (for example
from a Task Scheduler task). It starts Hub with no window and does not open the browser.

## Adding a tool

Copy any file in `public/js/tools/`, give it a new `id`, and add it to
`public/js/tools/registry.js`. Pushing to `main` republishes the web version.

## Third-party pieces

- pdf-lib (MIT) and pdf.js (Apache-2.0) in `public/vendor/`
- onnxruntime-web (MIT) in `public/vendor/bg/`
- emojibase-data (MIT), reshaped into `public/data/emoji.json`
- RMBG-1.4 background-removal model by BRIA AI, fetched from huggingface.co at
  run time and not included here. It is free for personal, non-commercial use only.
- ffmpeg and yt-dlp are downloaded by the PC version and not included here.
