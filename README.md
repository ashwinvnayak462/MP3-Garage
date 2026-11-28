# MP3 Garage

A lightweight, installable audio editor for trimming, reversing, merging, fading, adjusting volume, and exporting MP3 files. Audio is processed locally in the browser.

## Features

- Import MP3, WAV, M4A, AAC, OGG, and FLAC files
- Multi-file import and a session track list
- Waveform and precise start/end selection
- Stitch timeline for combining selected ranges from different songs
- Reorder and remove stitched segments
- Trim, reverse, merge, fade, and volume controls
- 192 kbps MP3 export
- Installable PWA for Android and iPhone
- Local-only processing with no account or backend

## Run locally

```sh
npm install
npm run dev
```

Open `http://localhost:5173/`.

## Build

```sh
npm run lint
npm run build
npm run preview
```

## Deploy

Build the `dist` directory and deploy it to any HTTPS static host, such as GitHub Pages or Cloudflare Pages. A secure origin is required for PWA installation.
