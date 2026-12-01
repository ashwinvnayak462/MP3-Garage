# MP3 Garage

An installable, client-side audio joiner. Import tracks, trim their start and end, set per-track volume, arrange the order, then export one MP3 or WAV. Audio stays on the device; no upload or account is involved.

## Features

- Multiple audio import with drag-and-drop; browsers decode formats they support (commonly MP3, WAV, M4A/AAC, OGG, and FLAC)
- Waveform thumbnails, individual playback, start/end trim, per-track volume, reorder, and remove
- Adjustable 0-10 second crossfade or silence gap between tracks
- WAV export or MP3 at 128, 192, or 320 kbps
- Export progress, in-app result preview, and a custom download filename
- Offline app shell and locally vendored MP3 encoder
- Responsive light/dark styling and install instructions for Android and iOS

## Run locally

No package install or build step is required. Serve this folder over localhost, for example:

```sh
npx serve .
```

Open the localhost URL printed by the server. PWA features and audio workers require localhost or HTTPS; opening `index.html` directly as a `file://` URL is not supported.

## Install on a phone

- Android: open the HTTPS site in Chrome and use the app's **Install app** button or Chrome's install menu.
- iPhone/iPad: open the HTTPS site in Safari, tap Share, then **Add to Home Screen**. iOS does not expose the Android install prompt event.

## Deploy

The GitHub Actions workflow publishes only the static app shell, icons, and vendor folder to GitHub Pages. Other static hosts work too: point Netlify or Cloudflare Pages at this folder with no build command and the repository root as the publish directory. HTTPS is required for installation and service workers.

## Known limitations

- Supported imports depend on the browser's Web Audio decoder. Some browsers cannot decode FLAC or OGG even though file selection accepts them; those files receive a clear decode error.
- Very long or high-resolution tracks use substantial memory while decoded and joined. Mobile browsers, especially iOS, may terminate a tab if available memory is exceeded.
- The MP3 encoder is pure JavaScript. Encoding happens in a Worker to keep controls responsive, but long exports can still take time.
- Audio stays on the device, but this app does not save unfinished projects between sessions.
- iOS PWA installation and offline behavior are subject to Safari's storage and background limits.

## Third-party code

The offline MP3 encoder is vendored at `vendor/lamejs.iife.js`; its LGPL-3.0 license is included at `vendor/LICENSE.lamejs`.
