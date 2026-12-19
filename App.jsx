import { useEffect, useMemo, useRef, useState } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import { pipeline, env } from "@huggingface/transformers";
import {
  ArrowDownToLine, AudioLines, Captions, Check, ChevronDown, Clapperboard,
  FileVideo2, Film, FolderOpen, LoaderCircle, LockKeyhole, Pause, Play,
  Sparkles, Type, Upload, WandSparkles
} from "lucide-react";

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = "Xenova/whisper-tiny.en";
const DEFAULT_STYLE = {
  fontSize: 42,
  color: "#ffffff",
  highlight: "#b9ff66",
  position: "bottom",
  background: "none",
  uppercase: true,
};

function formatTime(seconds) {
  const safe = Math.max(0, seconds || 0);
  return `${Math.floor(safe / 60)}:${(safe % 60).toFixed(1).padStart(4, "0")}`;
}

function wordsFromChunks(chunks = []) {
  const words = [];
  for (const chunk of chunks) {
    const text = (chunk.text || "").trim();
    if (!text) continue;
    const tokens = text.split(/\s+/).filter(Boolean);
    const start = Number(chunk.timestamp?.[0] ?? 0);
    const end = Number(chunk.timestamp?.[1] ?? start + Math.max(0.35, tokens.length * 0.28));
    const duration = Math.max(0.2, end - start);
    tokens.forEach((token, index) => {
      words.push({
        id: `${words.length}-${index}`,
        text: token,
        start: start + (duration * index) / tokens.length,
        end: start + (duration * (index + 1)) / tokens.length,
      });
    });
  }
  return words;
}

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const ffmpegRef = useRef(null);
  const recognizerRef = useRef(null);
  const rafRef = useRef(null);
  const exportStopRef = useRef(null);

  const [file, setFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [words, setWords] = useState([]);
  const [transcript, setTranscript] = useState("");
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [modelReady, setModelReady] = useState(false);

  const activeIndex = useMemo(() => {
    return words.findIndex((word) => currentTime >= word.start && currentTime < word.end);
  }, [words, currentTime]);

  const activeWord = activeIndex >= 0 ? words[activeIndex] : null;
  const displayWords = words.slice(Math.max(0, activeIndex - 3), Math.max(0, activeIndex - 3) + 7);

  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, [videoUrl]);

  function chooseFile(selected) {
    if (!selected) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setFile(selected);
    setVideoUrl(URL.createObjectURL(selected));
    setWords([]);
    setTranscript("");
    setError("");
    setStatus("idle");
    setCurrentTime(0);
  }

  async function getFFmpeg() {
    if (ffmpegRef.current?.loaded) return ffmpegRef.current;
    const ffmpeg = new FFmpeg();
    ffmpeg.on("log", ({ message }) => {
      if (message.toLowerCase().includes("error")) setProgress(message.slice(0, 120));
    });
    setProgress("Loading local video engine…");
    const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
    await ffmpeg.load({
      coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
    });
    ffmpegRef.current = ffmpeg;
    return ffmpeg;
  }

  async function getRecognizer() {
    if (recognizerRef.current) return recognizerRef.current;
    setProgress("Loading Whisper Tiny speech model…");
    recognizerRef.current = await pipeline("automatic-speech-recognition", MODEL_ID, {
      progress_callback: (info) => {
        if (info.status === "progress" && info.total) {
          setProgress(`Downloading speech model ${Math.round((info.loaded / info.total) * 100)}%`);
        } else if (info.status === "done") {
          setProgress("Speech model ready");
        }
      },
    });
    setModelReady(true);
    return recognizerRef.current;
  }

  async function generateCaptions() {
    if (!file) return;
    setStatus("working");
    setError("");
    try {
      const ffmpeg = await getFFmpeg();
      setProgress("Extracting audio locally…");
      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const inputName = `input.${ext}`;
      await ffmpeg.writeFile(inputName, await fetchFile(file));
      await ffmpeg.exec(["-i", inputName, "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", "audio.wav"]);
      const audioData = await ffmpeg.readFile("audio.wav");
      const audioBlob = new Blob([audioData], { type: "audio/wav" });
      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      await new Promise((resolve, reject) => {
        audio.onloadedmetadata = resolve;
        audio.onerror = reject;
      });
      const audioBuffer = await audioContextDecode(audioBlob);
      URL.revokeObjectURL(audioUrl);
      const recognizer = await getRecognizer();
      setProgress("Listening and creating timestamps…");
      const result = await recognizer(audioBuffer, {
        chunk_length_s: 25,
        stride_length_s: 5,
        return_timestamps: true,
      });
      const generated = wordsFromChunks(result.chunks || []);
      if (!generated.length && result.text) {
        const tokens = result.text.trim().split(/\s+/);
        const duration = videoRef.current?.duration || tokens.length * 0.35;
        tokens.forEach((token, index) => generated.push({
          id: String(index), text: token,
          start: (duration * index) / tokens.length,
          end: (duration * (index + 1)) / tokens.length,
        }));
      }
      setWords(generated);
      setTranscript(generated.map((word) => word.text).join(" "));
      setStatus("done");
      setProgress(generated.length ? `Created ${generated.length} word captions` : "No speech detected");
    } catch (err) {
      console.error(err);
      setError(err?.message || "Something went wrong while generating captions.");
      setStatus("error");
    }
  }

  async function audioContextDecode(blob) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const channel = buffer.getChannelData(0);
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    await context.close();
    return copy;
  }

  function updateTranscript(value) {
    setTranscript(value);
    const tokens = value.trim() ? value.trim().split(/\s+/) : [];
    const duration = videoRef.current?.duration || Math.max(tokens.length * 0.35, 1);
    setWords(tokens.map((token, index) => ({
      id: String(index),
      text: token,
      start: (duration * index) / Math.max(tokens.length, 1),
      end: (duration * (index + 1)) / Math.max(tokens.length, 1),
    })));
  }

  function drawFrame(ctx, video, time) {
    const width = 1080;
    const height = 1920;
    ctx.clearRect(0, 0, width, height);
    const ratio = Math.min(width / video.videoWidth, height / video.videoHeight);
    const drawW = video.videoWidth * ratio;
    const drawH = video.videoHeight * ratio;
    ctx.fillStyle = "#050608";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(video, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);

    const index = words.findIndex((word) => time >= word.start && time < word.end);
    if (index < 0) return;
    const group = words.slice(Math.max(0, index - 3), Math.min(words.length, index + 4));
    const lines = group.map((word) => word.text);
    const active = index - Math.max(0, index - 3);
    const fontSize = style.fontSize * (1080 / 430);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${fontSize}px Arial, sans-serif`;
    const line = lines.join(" ").toUpperCase();
    const maxWidth = 930;
    const pieces = [];
    let current = [];
    for (let i = 0; i < lines.length; i++) {
      const candidate = [...current, lines[i]].join(" ").toUpperCase();
      if (ctx.measureText(candidate).width > maxWidth && current.length) {
        pieces.push(current);
        current = [lines[i]];
      } else current.push(lines[i]);
    }
    if (current.length) pieces.push(current);
    const y = style.position === "top" ? 280 : style.position === "middle" ? 960 : 1580;
    const lineHeight = fontSize * 1.22;
    const flat = pieces.flat();
    const activeWordText = lines[active]?.toUpperCase();
    let cursorY = y - ((pieces.length - 1) * lineHeight) / 2;
    pieces.forEach((piece) => {
      const text = piece.map((w) => w.toUpperCase()).join(" ");
      const x = width / 2;
      const boxW = Math.min(ctx.measureText(text).width + 72, 990);
      if (style.background === "solid") {
        ctx.fillStyle = "rgba(0,0,0,.72)";
        roundRect(ctx, x - boxW / 2, cursorY - lineHeight / 2, boxW, lineHeight, 24);
        ctx.fill();
      }
      let xPos = x - ctx.measureText(text).width / 2;
      piece.forEach((word, wordIndex) => {
        const label = word.toUpperCase();
        const isActive = label === activeWordText && wordIndex === piece.indexOf(lines[active]);
        ctx.fillStyle = isActive ? style.highlight : style.color;
        ctx.shadowColor = "rgba(0,0,0,.85)";
        ctx.shadowBlur = 10;
        ctx.textAlign = "left";
        ctx.fillText(label, xPos, cursorY);
        xPos += ctx.measureText(label + " ").width;
      });
      cursorY += lineHeight;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function startPreviewLoop() {
    const tick = () => {
      const video = videoRef.current;
      if (video && canvasRef.current && video.videoWidth) {
        const ctx = canvasRef.current.getContext("2d");
        drawFrame(ctx, video, video.currentTime);
        setCurrentTime(video.currentTime);
      }
      if (video && !video.paused && !video.ended) rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }

  async function exportVideo() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !words.length) return;
    setExporting(true);
    setExportProgress(0);
    try {
      video.pause();
      video.currentTime = 0;
      await new Promise((resolve) => video.addEventListener("seeked", resolve, { once: true }));
      const canvasStream = canvas.captureStream(30);
      const sourceStream = video.captureStream ? video.captureStream() : video.mozCaptureStream?.();
      const audioTracks = sourceStream?.getAudioTracks() || [];
      const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus" : "video/webm";
      const recorder = new MediaRecorder(combined, { mimeType });
      const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      });
      recorder.start(250);
      const duration = video.duration || 1;
      const onTime = () => {
        setExportProgress(Math.min(99, Math.round((video.currentTime / duration) * 100)));
        drawFrame(canvas.getContext("2d"), video, video.currentTime);
      };
      video.addEventListener("timeupdate", onTime);
      video.onended = () => {
        video.removeEventListener("timeupdate", onTime);
        recorder.stop();
      };
      await video.play();
      await finished;
      canvasStream.getTracks().forEach((track) => track.stop());
      combined.getTracks().forEach((track) => track.stop());
      const blob = await finished;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${file.name.replace(/\.[^.]+$/, "")}-captioned.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportProgress(100);
    } catch (err) {
      console.error(err);
      setError("Export failed. Try Chrome or Edge and check that the video has finished loading.");
    } finally {
      setExporting(false);
      setIsPlaying(false);
    }
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play();
    else video.pause();
  }

  const setStyleValue = (key, value) => setStyle((old) => ({ ...old, [key]: value }));

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Caption Studio home">
          <span className="brand-mark"><Captions size={21} /></span>
          <span>caption<span className="brand-light">studio</span></span>
          <span className="beta">BETA</span>
        </a>
        <div className="topbar-right">
          <span className="privacy-pill"><LockKeyhole size={13} /> 100% local</span>
          <a className="github-link" href="https://github.com" target="_blank" rel="noreferrer">GitHub <ArrowDownToLine size={14} /></a>
        </div>
      </header>

      <section className="hero">
        <div className="eyebrow"><Sparkles size={14} /> YOUR WORDS, IN MOTION</div>
        <h1>Make every word<br /><span>hit different.</span></h1>
        <p>Animated captions for videos that stop the scroll.<br className="desktop-break" /> Private by design. Free by default.</p>
      </section>

      <section className="workspace">
        <div className="workspace-head">
          <div>
            <div className="section-kicker">WORKSPACE / 01</div>
            <h2>Your video</h2>
          </div>
          {file && <span className="file-tag"><FileVideo2 size={14} /> {file.name}</span>}
        </div>

        <div className={`editor-grid ${file ? "has-video" : ""}`}>
          <div className="preview-column">
            <div className="preview-frame">
              {videoUrl ? (
                <>
                  <video ref={videoRef} src={videoUrl} playsInline preload="metadata"
                    onPlay={() => { setIsPlaying(true); startPreviewLoop(); }}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                    onLoadedMetadata={() => {
                      const canvas = canvasRef.current;
                      if (canvas) {
                        canvas.width = 1080;
                        canvas.height = 1920;
                        drawFrame(canvas.getContext("2d"), event.currentTarget, 0);
                      }
                    }}
                  />
                  <canvas ref={canvasRef} className="caption-overlay" width="1080" height="1920" />
                  <button className="preview-play" onClick={togglePlayback} aria-label={isPlaying ? "Pause preview" : "Play preview"}>
                    {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                  </button>
                  <span className="preview-time">{formatTime(currentTime)} / {formatTime(videoRef.current?.duration || 0)}</span>
                </>
              ) : (
                <button className="dropzone" onClick={() => fileInputRef.current?.click()}>
                  <span className="upload-icon"><Upload size={23} /></span>
                  <strong>Drop your video here</strong>
                  <span>or click to browse files</span>
                  <small>MP4 · MOV · WEBM</small>
                </button>
              )}
            </div>
            {file && <div className="timeline"><span>{formatTime(currentTime)}</span><input aria-label="Video timeline" type="range" min="0" max={videoRef.current?.duration || 1} step="0.05" value={currentTime} onChange={(e) => {
              const next = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = next;
              setCurrentTime(next);
            }} /><span>{formatTime(videoRef.current?.duration || 0)}</span></div>}
            <input ref={fileInputRef} className="hidden-input" type="file" accept="video/*" onChange={(e) => chooseFile(e.target.files?.[0])} />
            <div className="preview-actions">
              <button className="secondary-button" onClick={() => fileInputRef.current?.click()}><FolderOpen size={15} /> {file ? "Replace video" : "Choose video"}</button>
              {file && <span className="local-note"><LockKeyhole size={13} /> Your file stays on this device</span>}
            </div>
          </div>

          <aside className="settings-panel">
            <div className="panel-heading"><div><span className="section-kicker">CUSTOMIZE / 02</span><h3>Caption style</h3></div><Type size={18} /></div>
            <div className="style-preview">
              <span className="mini-caption">MAKE IT <b>LOUD.</b></span>
              <span className="style-preview-label">LIVE STYLE PREVIEW</span>
            </div>
            <label className="control-label">FONT SIZE <strong>{style.fontSize}px</strong></label>
            <input className="range-control" type="range" min="24" max="58" value={style.fontSize} onChange={(e) => setStyleValue("fontSize", Number(e.target.value))} />
            <div className="control-row">
              <div><label className="control-label">TEXT COLOR</label><input className="color-input" type="color" value={style.color} onChange={(e) => setStyleValue("color", e.target.value)} /></div>
              <div><label className="control-label">HIGHLIGHT</label><input className="color-input" type="color" value={style.highlight} onChange={(e) => setStyleValue("highlight", e.target.value)} /></div>
            </div>
            <label className="control-label">CAPTION POSITION</label>
            <div className="segmented">
              {["top", "middle", "bottom"].map((position) => <button key={position} className={style.position === position ? "selected" : ""} onClick={() => setStyleValue("position", position)}>{position}</button>)}
            </div>
            <label className="control-label">BACKGROUND</label>
            <div className="segmented">
              <button className={style.background === "none" ? "selected" : ""} onClick={() => setStyleValue("background", "none")}>None</button>
              <button className={style.background === "solid" ? "selected" : ""} onClick={() => setStyleValue("background", "solid")}>Solid</button>
            </div>
            <div className="settings-foot"><span><Check size={14} /> Changes update instantly</span></div>
          </aside>
        </div>
      </section>

      <section className="transcript-section">
        <div className="transcript-head">
          <div><div className="section-kicker">TRANSCRIPTION / 03</div><h2>Words, on beat.</h2></div>
          <button className="generate-button" disabled={!file || status === "working"} onClick={generateCaptions}>
            {status === "working" ? <LoaderCircle className="spin" size={16} /> : <WandSparkles size={16} />}
            {status === "working" ? "Working…" : words.length ? "Regenerate captions" : "Generate captions"}
          </button>
        </div>
        <div className="transcript-card">
          {words.length ? (
            <>
              <div className="transcript-meta"><span><AudioLines size={14} /> {words.length} words detected</span><span>EDITABLE TRANSCRIPT</span></div>
              <textarea value={transcript} onChange={(e) => updateTranscript(e.target.value)} spellCheck="false" aria-label="Edit transcript" />
              <div className="word-chips">{displayWords.map((word, index) => <span key={word.id} className={word === activeWord ? "word-chip active" : "word-chip"}>{word.text}</span>)}</div>
            </>
          ) : (
            <div className="empty-transcript"><span className="empty-icon"><AudioLines size={21} /></span><div><strong>Your transcript will show up here</strong><p>Upload a video, then generate captions with on-device Whisper AI.</p></div></div>
          )}
          {(status === "working" || progress) && <div className="progress-line"><span className={status === "working" ? "pulse-dot" : "done-dot"} />{progress}</div>}
          {error && <div className="error-message">{error}</div>}
        </div>
      </section>

      <section className="export-strip">
        <div className="export-copy"><span className="export-icon"><Film size={20} /></span><div><strong>Ready for the feed?</strong><p>Export your video with captions burned in.</p></div></div>
        <button className="export-button" disabled={!words.length || exporting} onClick={exportVideo}>
          {exporting ? <LoaderCircle className="spin" size={16} /> : <ArrowDownToLine size={16} />}
          {exporting ? `Exporting ${exportProgress}%` : "Export video"}
        </button>
      </section>

      <footer><span>CAPTION STUDIO © 2026</span><span>MADE FOR THE PEOPLE WHO MAKE THINGS <span className="footer-star">✳</span></span><span>OPEN SOURCE · MIT LICENSE</span></footer>
    </main>
  );
}