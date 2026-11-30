// Zapplink Voices – 20 free open-source TTS voices. Engine: Kokoro-82M via kokoro-js (runs in the browser).
const KOKORO_CDN = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm";
const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const safe = (fn) => { try { return fn(); } catch { return null; } };

const LOCAL_API = "http://localhost:8787";
const state = { voices: [], sampleText: "", voice: null, engine: "hd", filter: "all", tts: null, loading: null, blobUrl: null };

/* ---------- helpers ---------- */
const hueOf = (i) => (i * 47 + 250) % 360;
const groupOf = (v) => {
  const t = v.tags.join(" ");
  if (/calm|soft|gentle|warm|elegant/.test(t)) return "calm";
  if (/energetic|hype|playful|cheerful|casual|youth|friendly|vlog|motivational|ad/.test(t)) return "energetic";
  if (/news|formal|pro|explainer|guide/.test(t)) return "pro";
  return "story";
};
const FILTERS = [
  ["all", "All"], ["F", "Female"], ["M", "Male"], ["US", "US accent"], ["UK", "UK accent"], ["HI", "Hindi"],
  ["story", "Narration"], ["pro", "Professional"], ["energetic", "Energetic"], ["calm", "Calm & warm"],
];
const matches = (v, f) => f === "all" || v.gender === f || v.accent === f || v.group === f;
const avatar = (v) => {
  const a = el("span", { className: "avatar", textContent: v.name[0] });
  a.style.setProperty("--h", v.hue);
  return a;
};
const setStatus = (t) => ($("#status").textContent = t);

/* ---------- shared audio player + visualizer ---------- */
const audio = new Audio();
audio.preload = "auto";
let actx, analyser, data;
const canvas = $("#viz");
const g = canvas.getContext("2d");

function ensureAnalyser() {
  if (actx) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const src = actx.createMediaElementSource(audio);
    analyser = actx.createAnalyser();
    analyser.fftSize = 128;
    data = new Uint8Array(analyser.frequencyBinCount);
    src.connect(analyser);
    analyser.connect(actx.destination);
  } catch { actx = null; }
}
function draw() {
  requestAnimationFrame(draw);
  if (!canvas.offsetParent) return;
  const w = canvas.width, h = canvas.height;
  g.clearRect(0, 0, w, h);
  const n = 28, bw = w / n;
  if (analyser && !audio.paused) analyser.getByteFrequencyData(data);
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "#a78bfa"); grad.addColorStop(.6, "#22d3ee"); grad.addColorStop(1, "#f472b6");
  g.fillStyle = grad;
  for (let i = 0; i < n; i++) {
    const v = analyser && !audio.paused ? data[Math.floor(i * 1.6)] / 255 : 0.08;
    const bh = Math.max(3, v * h);
    g.beginPath();
    g.roundRect(i * bw + 1, (h - bh) / 2, bw - 3, bh, 2);
    g.fill();
  }
}
draw();

function play(src, title, sub, { download = null, card = null } = {}) {
  ensureAnalyser();
  actx?.resume();
  document.querySelectorAll(".card.playing").forEach((c) => c.classList.remove("playing"));
  audio.src = src;
  audio.play().catch(() => setStatus("Tap play again – the browser blocked autoplay."));
  $("#now").hidden = false;
  $("#nowTitle").textContent = title;
  $("#nowSub").textContent = sub;
  const dl = $("#dl");
  dl.hidden = !download;
  if (download) { dl.href = src; dl.download = download; }
  state.playingCard = card;
}
audio.addEventListener("play", () => { $("#nowPlay").textContent = "❚❚"; state.playingCard?.classList.add("playing"); syncPlayIcons(); });
audio.addEventListener("pause", () => { $("#nowPlay").textContent = "▶"; state.playingCard?.classList.remove("playing"); syncPlayIcons(); });
audio.addEventListener("ended", () => { state.playingCard?.classList.remove("playing"); syncPlayIcons(); });
audio.addEventListener("timeupdate", () => { if (audio.duration) $("#seek").value = (audio.currentTime / audio.duration) * 1000; });
$("#seek").addEventListener("input", (e) => { if (audio.duration) audio.currentTime = (e.target.value / 1000) * audio.duration; });
$("#nowPlay").addEventListener("click", () => (audio.paused ? audio.play() : audio.pause()));
function syncPlayIcons() {
  document.querySelectorAll(".card .play").forEach((b) => {
    const c = b.closest(".card");
    b.textContent = c.classList.contains("playing") && !audio.paused ? "❚❚" : "▶";
  });
}

/* ---------- voices UI ---------- */
function renderMarquee() {
  const names = state.voices.map((v) => `${v.name} · ${v.tone}`);
  $("#marquee").replaceChildren(...[...names, ...names].map((t) => el("span", { textContent: t })));
}
function renderFilters() {
  $("#filters").replaceChildren(...FILTERS.map(([k, label]) => {
    const b = el("button", { className: "chip" + (k === state.filter ? " on" : ""), textContent: label, type: "button" });
    b.onclick = () => { state.filter = k; renderFilters(); renderGrid(); };
    return b;
  }));
}
function renderGrid() {
  const grid = $("#grid");
  grid.replaceChildren(...state.voices.filter((v) => matches(v, state.filter)).map((v) => {
    const card = el("article", { className: "card" });
    card.style.setProperty("--h", v.hue);
    const playBtn = el("button", { className: "play", textContent: "▶", type: "button", ariaLabel: `Play ${v.name} sample` });
    playBtn.onclick = () => {
      if (state.playingCard === card && !audio.paused) return audio.pause();
      play(`samples/${v.id}.mp3`, `${v.name} – ${v.tone}`, v.lang === "hi" ? "नमूना · Sample" : "Sample", { card });
    };
    const useBtn = el("button", { className: "btn ghost sm", textContent: "Use this voice", type: "button" });
    useBtn.onclick = () => { selectVoice(v.id); $("#studio").scrollIntoView({ behavior: "smooth" }); $("#text").focus({ preventScroll: true }); };
    card.append(
      el("div", { className: "card-top" }, avatar(v), el("div", {}, el("h3", { textContent: v.name }), el("div", { className: "tone", textContent: v.tone }))),
      el("p", { className: "use-for", textContent: v.use }),
      el("div", { className: "meta" }, el("span", { textContent: v.gender === "F" ? "Female" : "Male" }), el("span", { textContent: v.accent === "HI" ? "Hindi" : v.accent })),
      el("div", { className: "card-actions" }, playBtn, el("div", { className: "bars" }, ...Array.from({ length: 5 }, () => el("b"))), useBtn),
    );
    return card;
  }));
  observe(grid.querySelectorAll(".card"));
}
function selectVoice(id) {
  state.voice = state.voices.find((v) => v.id === id) || state.voices[0];
  const v = state.voice;
  $("#pickName").textContent = v.name;
  $("#pickTone").textContent = `${v.tone} · ${v.gender === "F" ? "Female" : "Male"} · ${v.accent === "HI" ? "Hindi" : v.accent}`;
  $("#pickAvatar").replaceWith(Object.assign(avatar(v), { id: "pickAvatar" }));
  safe(() => { localStorage.setItem("dhun.voice", v.id); localStorage.setItem(`dhun.voice.${v.lang}`, v.id); });
  renderCode();
}
function renderPicker() {
  $("#pickerList").replaceChildren(...state.voices.map((v) => {
    const b = el("button", { className: "pi" + (v.id === state.voice.id ? " on" : ""), type: "button" }, avatar(v), el("span", { className: "grow" }, el("b", { textContent: v.name }), el("small", { textContent: `${v.tone} · ${v.gender === "F" ? "F" : "M"} · ${v.accent === "HI" ? "Hindi" : v.accent}` })));
    b.onclick = () => { selectVoice(v.id); $("#picker").hidden = true; };
    return b;
  }));
}
$("#voicePick").onclick = () => { renderPicker(); $("#picker").hidden = false; };
$("#pickerClose").onclick = () => ($("#picker").hidden = true);
$("#picker").addEventListener("click", (e) => { if (e.target.id === "picker") e.target.hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#picker").hidden = true; });

/* ---------- studio: engine switch, text, speed ---------- */
const text = $("#text");
const updateCount = () => ($("#count").textContent = `${text.value.length} / ${text.maxLength}`);
text.addEventListener("input", updateCount);
updateCount();
document.querySelectorAll(".chip-btn").forEach((b) => (b.onclick = () => { text.value = b.dataset.sample; updateCount(); }));
$("#speed").addEventListener("input", (e) => ($("#speedOut").textContent = `${Number(e.target.value).toFixed(1)}×`));
document.querySelectorAll("[data-engine]").forEach((b) => (b.onclick = () => {
  state.engine = b.dataset.engine;
  document.querySelectorAll("[data-engine]").forEach((x) => x.classList.toggle("on", x === b));
  $("#panel-hd").hidden = state.engine !== "hd";
  $("#panel-sys").hidden = state.engine !== "sys";
  setStatus(state.engine === "hd" ? "First HD run downloads a ~90 MB model once, then it works offline." : "Instant mode uses your device's built-in voices.");
}));

/* auto voice: pick a Hindi or English voice from the script language */
const autoBox = $("#autoVoice");
autoBox.checked = safe(() => localStorage.getItem("dhun.auto")) !== "0";
autoBox.addEventListener("change", () => { safe(() => localStorage.setItem("dhun.auto", autoBox.checked ? "1" : "0")); autoPick(); });
const DEVANAGARI = /[\u0900-\u097F]/g;
function scriptLang(t) {
  const hi = (t.match(DEVANAGARI) || []).length;
  const letters = (t.match(/\p{L}/gu) || []).length;
  if (!letters) return null;
  return hi / letters > 0.3 ? "hi" : "en";
}
function autoPick() {
  if (!autoBox.checked || !state.voices.length) return;
  const lang = scriptLang(text.value);
  if (!lang || lang === state.voice.lang) return;
  const remembered = safe(() => localStorage.getItem(`dhun.voice.${lang}`));
  const next = state.voices.find((v) => v.id === remembered && v.lang === lang) || state.voices.find((v) => v.lang === lang);
  if (!next) return;
  selectVoice(next.id);
  setStatus(lang === "hi" ? `Auto: Hindi text detected → ${next.name} (${next.tone}).` : `Auto: English text detected → ${next.name} (${next.tone}).`);
}
text.addEventListener("input", autoPick);

/* system (browser) voices – instant + Hindi */
const LANGS = [["hi", "Hindi – हिन्दी"], ["en-IN", "English (India)"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["bn", "Bengali"], ["ta", "Tamil"], ["te", "Telugu"], ["mr", "Marathi"], ["gu", "Gujarati"], ["ur", "Urdu"], ["es", "Spanish"], ["fr", "French"], ["de", "German"]];
function fillSysVoices() {
  const list = safe(() => speechSynthesis.getVoices()) || [];
  const lang = $("#lang").value;
  const vs = list.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang.toLowerCase()));
  $("#sysVoice").replaceChildren(...(vs.length ? vs : [{ name: "No voice for this language on your device", voiceURI: "" }]).map((v) => el("option", { value: v.voiceURI, textContent: v.name })));
}
$("#lang").replaceChildren(...LANGS.map(([v, t]) => el("option", { value: v, textContent: t })));
$("#lang").addEventListener("change", fillSysVoices);
safe(() => { speechSynthesis.onvoiceschanged = fillSysVoices; });
fillSysVoices();

function speakSystem(hint = "") {
  if (!("speechSynthesis" in window)) return setStatus("This browser has no built-in speech. Use the HD voice.");
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.value.trim());
  const v = speechSynthesis.getVoices().find((x) => x.voiceURI === $("#sysVoice").value);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = $("#lang").value;
  u.rate = Number($("#speed").value);
  u.onstart = () => setStatus(("Speaking… " + hint).trim());
  u.onend = () => setStatus(("Done. " + hint).trim());
  u.onerror = () => setStatus(("Could not speak with a device voice. " + hint).trim());
  speechSynthesis.speak(u);
}

/* HD engine (Kokoro in the browser) */
async function loadModel() {
  if (state.tts) return state.tts;
  state.loading ??= (async () => {
    const { KokoroTTS } = await import(KOKORO_CDN);
    const files = {};
    return KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: "q8", device: "wasm",
      progress_callback: (p) => {
        if (p.status === "progress" && p.file) {
          files[p.file] = p;
          const big = Object.values(files).reduce((a, b) => (b.total > a.total ? b : a));
          setProgress(big.progress / 100);
          setStatus(`Downloading voice model… ${Math.round(big.progress)}% (one time only)`);
        }
      },
    });
  })();
  try { state.tts = await state.loading; return state.tts; } finally { if (!state.tts) state.loading = null; }
}
function setProgress(f) { $("#prog").hidden = f == null; $("#prog i").style.width = `${Math.round((f || 0) * 100)}%`; }
function chunkText(t, max = 280) {
  const parts = t.replace(/\s+/g, " ").match(/[^.!?।\n]+[.!?।]*\s*/g) || [t];
  const out = []; let cur = "";
  for (const p of parts) {
    if ((cur + p).length > max && cur) { out.push(cur.trim()); cur = ""; }
    cur += p;
    while (cur.length > max * 1.5) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function toWav(float32, rate) {
  const buf = new ArrayBuffer(44 + float32.length * 2), dv = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); dv.setUint32(4, 36 + float32.length * 2, true); w(8, "WAVEfmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, "data"); dv.setUint32(40, float32.length * 2, true);
  float32.forEach((s, i) => dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([buf], { type: "audio/wav" });
}
async function generateHindi() {
  setStatus("Hindi HD runs on your local Zapplink Voices server (node dhun-tts.mjs --serve)…");
  let res;
  try {
    res = await fetch(`${LOCAL_API}/tts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: text.value, voice: state.voice.id, speed: Number($("#speed").value) }) });
  } catch {
    throw new Error("local");
  }
  if (!res.ok) throw new Error("local");
  const blob = await res.blob();
  if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
  state.blobUrl = URL.createObjectURL(blob);
  play(state.blobUrl, `${state.voice.name} – ${state.voice.tone}`, text.value.slice(0, 60), { download: `dhun-${state.voice.id}.wav` });
  setStatus("Done. Use the bar below to play or download.");
}
async function generateHD() {
  if (state.voice.lang === "hi") return generateHindi();
  const tts = await loadModel();
  const chunks = chunkText(text.value);
  const pieces = []; let rate = 24000, total = 0;
  for (let i = 0; i < chunks.length; i++) {
    setStatus(`Generating… part ${i + 1} of ${chunks.length}`);
    setProgress(i / chunks.length);
    await new Promise((r) => setTimeout(r, 30)); // let the UI paint
    const a = await tts.generate(chunks[i], { voice: state.voice.id, speed: Number($("#speed").value) });
    pieces.push(a.audio); rate = a.sampling_rate; total += a.audio.length;
  }
  const all = new Float32Array(total); let o = 0;
  for (const p of pieces) { all.set(p, o); o += p.length; }
  const blob = toWav(all, rate);
  if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
  state.blobUrl = URL.createObjectURL(blob);
  play(state.blobUrl, `${state.voice.name} – ${state.voice.tone}`, text.value.slice(0, 60), { download: `dhun-${state.voice.id}.wav` });
  setStatus(`Done – ${(total / rate).toFixed(1)}s of audio. Use the bar below to play or download.`);
}

$("#gen").addEventListener("click", async () => {
  if (!text.value.trim()) return setStatus("Type some text first.");
  if (state.engine === "sys") return speakSystem();
  const btn = $("#gen");
  btn.disabled = true; $(".spin", btn).hidden = false; $("#genLabel").textContent = "Working…";
  try { await generateHD(); }
  catch (e) {
    console.error(e);
    if (e.message === "local") {
      // Auto fallback: speak Hindi with the device's built-in voice so the user is never stuck.
      $("#lang").value = "hi"; fillSysVoices();
      const hint = "(Hindi HD server isn't running, so the device voice is used and can't be downloaded. For HD + download run: node voices/cli/dhun-tts.mjs --serve)";
      setStatus("Using your device's Hindi voice… " + hint);
      speakSystem(hint);
    } else {
      setStatus("HD voice failed to load (needs internet once). You can use Instant mode meanwhile.");
    }
  }
  finally { btn.disabled = false; $(".spin", btn).hidden = true; $("#genLabel").textContent = "Generate speech"; setProgress(null); }
});

/* ---------- use anywhere ---------- */
const TABS = {
  Terminal: {
    note: "Needs Node 18+. Hindi voices also need espeak-ng (apt install espeak-ng / brew install espeak-ng). First run downloads the model (~90 MB) and caches it. Fully offline after that.",
    code: (v) => `git clone https://github.com/digyservice-oss/Dhun && cd Dhun/voices/cli
npm install

node dhun-tts.mjs "Hello from Zapplink" --voice ${v} -o hello.wav
node dhun-tts.mjs --list                       # all 20 voices
node dhun-tts.mjs "नमस्ते दोस्तों" --voice hf_alpha -o hindi.wav   # Hindi
echo "read this aloud" | node dhun-tts.mjs --voice ${v}`,
  },
  "HTTP API": {
    note: "Start once, call from anything: curl, Python, n8n, Zapier, your own app.",
    code: (v) => `node dhun-tts.mjs --serve --port 8787

curl -X POST http://localhost:8787/tts \\
  -H "content-type: application/json" \\
  -d '{"text":"Hello from Zapplink","voice":"${v}","speed":1}' \\
  --output hello.wav

curl http://localhost:8787/voices              # list voices as JSON`,
  },
  Claude: {
    note: "Works in Claude Code or any agent with a shell. Add this to your CLAUDE.md so it always knows how.",
    code: (v) => `## Text to speech
To turn text into speech, run:
  node voices/cli/dhun-tts.mjs "<text>" --voice ${v} -o out.wav
Voices: run \`node voices/cli/dhun-tts.mjs --list\`
Pick the voice by tone (narrator, news, calm, motivational...).`,
  },
  "n8n / Workflow": {
    note: "HTTP Request node → binary response. Feed the WAV to Telegram, Drive, WhatsApp, anything.",
    code: (v) => `HTTP Request node
  Method:           POST
  URL:              http://localhost:8787/tts
  Send Body:        JSON
  Body:             { "text": "{{ $json.text }}", "voice": "${v}" }
  Response Format:  File   (binary property: data)

Or "Execute Command" node:
  node /path/to/Dhun/voices/cli/dhun-tts.mjs "{{ $json.text }}" --voice ${v} -o /tmp/out.wav`,
  },
  "Web page": {
    note: "Drop into any page. Audio is generated on the visitor's device.",
    code: (v) => `<script type="module">
import { KokoroTTS } from "${KOKORO_CDN}";
const tts = await KokoroTTS.from_pretrained("${MODEL_ID}", { dtype: "q8", device: "wasm" });
const audio = await tts.generate("Hello from Zapplink", { voice: "${v}" });
new Audio(URL.createObjectURL(audio.toBlob())).play();
</script>`,
  },
};
let tab = "Terminal";
function renderCode() {
  const id = state.voice?.id || "af_heart";
  $("#useTabs").replaceChildren(...Object.keys(TABS).map((k) => {
    const b = el("button", { textContent: k, type: "button", className: k === tab ? "on" : "" });
    b.onclick = () => { tab = k; renderCode(); };
    return b;
  }));
  $("#codeBox").textContent = TABS[tab].code(id);
  $("#codeNote").textContent = TABS[tab].note;
}
$("#copyCode").onclick = async (e) => {
  try { await navigator.clipboard.writeText($("#codeBox").textContent); e.target.textContent = "Copied ✓"; }
  catch { e.target.textContent = "Select & copy"; }
  setTimeout(() => (e.target.textContent = "Copy"), 1600);
};

/* ---------- effects ---------- */
const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
function observe(nodes) { nodes.forEach((n) => { n.classList.add("reveal"); io ? io.observe(n) : n.classList.add("in"); }); }
observe(document.querySelectorAll(".reveal"));
document.addEventListener("pointermove", (e) => {
  const t = e.target.closest?.("[data-spot], .card");
  if (!t) return;
  const r = t.getBoundingClientRect();
  t.style.setProperty("--mx", `${e.clientX - r.left}px`);
  t.style.setProperty("--my", `${e.clientY - r.top}px`);
});

/* ---------- boot ---------- */
try {
  const res = await fetch("voices.json");
  const cfg = await res.json();
  state.sampleText = cfg.sampleText;
  state.voices = cfg.voices.map((v, i) => ({ ...v, hue: hueOf(i), group: groupOf(v) }));
  renderMarquee(); renderFilters(); renderGrid();
  selectVoice(safe(() => localStorage.getItem("dhun.voice")) || "af_heart");
} catch (e) {
  console.error(e);
  $("#grid").textContent = "Could not load voices.json – open this page through a web server (e.g. npx serve), not file://";
}
