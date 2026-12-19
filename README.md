# Caption Studio

A local-first browser tool for turning short videos into animated, word-by-word captions. Import a video, run on-device speech recognition, tweak the caption style, and export a captioned WebM.

**No account. No watermark. No subscription. No video upload.**

> This is a browser-based open-source starter project. Video and audio processing happens in your browser. On the first transcription, Transformers.js downloads the selected speech model from Hugging Face and caches it in the browser; the media itself is never sent to a server. If you need a fully air-gapped setup, pre-cache/host the model assets yourself and configure the Transformers.js environment accordingly.

## Features

- Local video preview and local audio extraction using FFmpeg.wasm.
- On-device speech recognition with Whisper Tiny (English).
- Word-by-word animated captions, with editable transcript text.
- Caption position, font size, text colour, highlight colour, and background controls.
- Export a captioned WebM using the browser's canvas and MediaRecorder APIs.
- Responsive dark UI; no backend or API key.

## Requirements

- Node.js 20.19+ or 22.12+ recommended.
- A current Chromium-based browser (Chrome or Edge recommended). Firefox/Safari support depends on WebCodecs, MediaRecorder, and FFmpeg.wasm compatibility.
- A reasonably modern computer. The first model download can take a little while.

## Run locally

```bash
git clone https://github.com/YOUR_USERNAME/auto-captions-studio.git
cd auto-captions-studio
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

For a production build:

```bash
npm run build
npm run preview
```

## How to use

1. Click **Choose video** and select an MP4, WebM, or MOV file.
2. Click **Generate captions**. The app extracts audio in the browser and runs Whisper Tiny locally.
3. Edit the transcript in the text field if needed. Word timings are estimated evenly within Whisper's returned speech chunks, so check timing on fast speech or long pauses.
4. Pick a caption style and click **Export video**.
5. Save the generated `.webm` file.

## Privacy and model download

- Your selected video and extracted audio stay in your browser tab.
- The speech model is downloaded from Hugging Face on first use and cached by the browser. This is the only network dependency during normal use; there is no app server receiving your media.
- The project uses the `Xenova/whisper-tiny.en` model through Transformers.js. You can change the model in `src/App.jsx`.
- FFmpeg.wasm core files are loaded from jsDelivr in this starter. To run completely offline, download and self-host the FFmpeg core files and point `toBlobURL` at those local assets.

## Known limitations

- Speech recognition accuracy varies with accents, music, noise, and recording quality.
- Word timing is approximated from Whisper chunk timestamps rather than true forced-alignment timestamps. Review the captions before exporting.
- Export is real-time because the browser records a canvas stream while the video plays. Keep this tab active during export.
- Export is WebM. MP4 encoding is not included because reliable H.264 encoding support varies by browser and device.
- Large videos may require substantial memory. Short-form clips are recommended.

## Tech stack

React · Vite · Transformers.js · Whisper Tiny · FFmpeg.wasm · Canvas · MediaRecorder

## License

MIT. See [LICENSE](LICENSE).
