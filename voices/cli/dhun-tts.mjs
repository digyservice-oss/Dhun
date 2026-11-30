#!/usr/bin/env node
// Dhun Voices CLI + local HTTP API. Free, offline after first model download.
//
//   node dhun-tts.mjs "Hello world" --voice am_adam -o hello.wav
//   node dhun-tts.mjs --list
//   node dhun-tts.mjs --serve [--port 8787]      -> POST /tts {text, voice, speed} => audio/wav
//   echo "text from stdin" | node dhun-tts.mjs --voice af_heart -o out.wav

import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(join(here, "..", "..", "docs", "voices.json"), "utf8"));
const ids = new Set(catalog.voices.map((v) => v.id));

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(name);
  return i === -1 ? def : args[i + 1];
};
const has = (name) => args.includes(name);
const positional = args.filter((a, i) => !a.startsWith("-") && !args[i - 1]?.startsWith("-") ).join(" ");

if (has("--help") || has("-h")) {
  console.log(`Dhun Voices - free text-to-speech
Usage:
  dhun-tts "text" [--voice af_heart] [--speed 1] [-o out.wav]
  dhun-tts --list
  dhun-tts --serve [--port 8787]
Voices: ${[...ids].join(", ")}`);
  process.exit(0);
}

if (has("--list")) {
  for (const v of catalog.voices) console.log(`${v.id.padEnd(12)} ${v.gender} ${v.accent.padEnd(2)}  ${v.tone.padEnd(24)} ${v.use}`);
  process.exit(0);
}

let ttsPromise;
function getTTS() {
  ttsPromise ??= import("kokoro-js").then(({ KokoroTTS }) => {
    console.error("Loading model (first run downloads ~90 MB, then cached)...");
    return KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
  });
  return ttsPromise;
}

// Hindi voices (hf_*, hm_*) need Hindi phonemes from the system `espeak-ng` binary
// (apt install espeak-ng | brew install espeak-ng). English voices need nothing extra.
function hindiPhonemes(text) {
  // Phonemize clause by clause and keep the punctuation, so Kokoro gets natural pauses (rhythm).
  // Default = original behaviour (no extra pauses). Set DHUN_HINDI_PAUSES=1 to keep punctuation as pauses.
  const keepPause = process.env.DHUN_HINDI_PAUSES === "1";
  const parts = keepPause ? text.replace(/\s+/g, " ").split(/([,;:।.!?])/) : [text.replace(/\s+/g, " ")];
  const out = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    if (/^[,;:।.!?]$/.test(part)) { out.push(part === "।" ? "." : part); continue; }
    try {
      out.push(execFileSync("espeak-ng", ["-v", "hi", "-q", "--ipa", "--sep=", part], { encoding: "utf8" })
        .replace(/\s*\n\s*/g, " ").replace(/\u200d/g, "").trim());
    } catch {
      throw new Error("Hindi voices need espeak-ng installed (apt install espeak-ng / brew install espeak-ng)");
    }
  }
  return out.join(" ").replace(/\s+([,;:.!?])/g, "$1");
}
// Softer, warmer timbre: two cascaded one-pole low-pass filters + slightly lower level.
function soften(f32, rate, fc = 4200, gain = 0.88) {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / rate);
  const out = new Float32Array(f32.length);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < f32.length; i++) { y1 += a * (f32[i] - y1); y2 += a * (y1 - y2); out[i] = y2 * gain; }
  return out;
}
const chunk = (t, max = 220) => {
  const parts = t.replace(/\s+/g, " ").match(/[^.!?।\n]+[.!?।]*\s*/g) || [t];
  const out = []; let cur = "";
  for (const p of parts) { if ((cur + p).length > max && cur) { out.push(cur.trim()); cur = ""; } cur += p; }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
function wav16(f32, rate) {
  const b = Buffer.alloc(44 + f32.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + f32.length * 2, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(f32.length * 2, 40);
  f32.forEach((x, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return b;
}

async function speak(text, voice = "af_heart", speed = 1) {
  if (!text?.trim()) throw new Error("text is empty");
  if (!ids.has(voice)) throw new Error(`unknown voice "${voice}". Run --list`);
  const sp = Math.min(2, Math.max(0.5, Number(speed) || 1));
  const tts = await getTTS();
  const meta = catalog.voices.find((v) => v.id === voice);
  if (meta.lang === "hi") {
    const hs = sp * (meta.speed || 1); // per-voice base pace (Hindi reads a bit fast by default)
    const pieces = []; let rate = 24000, n = 0;
    for (const c of chunk(text)) {
      const { input_ids } = tts.tokenizer(hindiPhonemes(c), { truncation: true });
      const a = await tts.generate_from_ids(input_ids, { voice, speed: hs });
      pieces.push(a.audio); rate = a.sampling_rate; n += a.audio.length;
    }
    const all = new Float32Array(n); let o = 0;
    for (const p of pieces) { all.set(p, o); o += p.length; }
    return wav16(meta.soft ? soften(all, rate) : all, rate);
  }
  const audio = await tts.generate(text, { voice, speed: sp });
  return Buffer.from(await audio.toBlob().arrayBuffer());
}

if (has("--serve")) {
  const port = Number(flag("--port", 8787));
  const host = flag("--host", "127.0.0.1"); // use --host 0.0.0.0 only behind a firewall + DHUN_API_KEY
  const apiKey = process.env.DHUN_API_KEY || "";
  const voiceMap = (() => { try { return JSON.parse(readFileSync(join(here, "voice-map.json"), "utf8")); } catch { return {}; } })();
  const defaults = { en: process.env.DHUN_DEFAULT_EN || "af_heart", hi: process.env.DHUN_DEFAULT_HI || "hf_beta" };
  let queue = Promise.resolve(); // one synthesis at a time (CPU bound)

  // Known id -> itself; id in voice-map.json -> mapped; otherwise pick by script (Devanagari = Hindi).
  const resolveVoice = (requested, text, gender) => {
    if (ids.has(requested)) return requested;
    if (voiceMap[requested] && ids.has(voiceMap[requested])) return voiceMap[requested];
    const hi = (text.match(/[\u0900-\u097F]/g) || []).length > 3;
    const lang = hi ? "hi" : "en";
    const g = /^(m|male)$/i.test(gender || "") ? "M" : /^(f|female)$/i.test(gender || "") ? "F" : null;
    const pick = g && catalog.voices.find((v) => v.lang === lang && v.gender === g);
    return pick ? pick.id : defaults[lang];
  };
  const toMp3 = (wav) => new Promise((resolve) => {
    let ff;
    try { ff = spawn("ffmpeg", ["-loglevel", "error", "-i", "pipe:0", "-f", "mp3", "-b:a", "128k", "pipe:1"]); } catch { return resolve(null); }
    const out = [];
    ff.stdout.on("data", (d) => out.push(d));
    ff.on("error", () => resolve(null));
    ff.on("close", (code) => resolve(code === 0 && out.length ? Buffer.concat(out) : null));
    ff.stdin.on("error", () => {});
    ff.stdin.end(wav);
  });
  const readJson = async (req) => {
    let body = "";
    for await (const c of req) { body += c; if (body.length > 200_000) throw new Error("body too large"); }
    return JSON.parse(body || "{}");
  };
  const send = (res, code, type, data) => { res.writeHead(code, { "content-type": type, "content-length": Buffer.byteLength(data) }); res.end(data); };
  const sendJson = (res, code, obj) => send(res, code, "application/json", JSON.stringify(obj));
  const synth = (text, voice, speed, wantMp3) => {
    const job = queue.then(async () => {
      const wav = await speak(text, voice, speed);
      const mp3 = wantMp3 ? await toMp3(wav) : null;
      return mp3 ? { buf: mp3, type: "audio/mpeg" } : { buf: wav, type: "audio/wav" };
    });
    queue = job.catch(() => {});
    return job;
  };

  createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "content-type,xi-api-key,authorization");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/health") return sendJson(res, 200, { ok: true });
    if (apiKey) {
      const given = req.headers["xi-api-key"] || (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (given !== apiKey) return sendJson(res, 401, { error: "invalid or missing API key" });
    }
    try {
      if (req.method === "GET" && url.pathname === "/voices") return sendJson(res, 200, catalog.voices);
      if (req.method === "GET" && url.pathname === "/v1/voices") {
        return sendJson(res, 200, { voices: catalog.voices.map((v) => ({
          voice_id: v.id, name: v.name, category: "premade",
          labels: { gender: v.gender === "F" ? "female" : "male", accent: v.accent, language: v.lang, description: v.tone, use_case: v.use },
        })) });
      }
      if (req.method === "POST" && url.pathname === "/tts") {
        const { text, voice, speed, format } = await readJson(req);
        const r = await synth(text || "", resolveVoice(voice, text || ""), speed, format === "mp3");
        return send(res, 200, r.type, r.buf);
      }
      // Drop-in style route for agents/automations: POST /v1/text-to-speech/<voice_id>
      const m = req.method === "POST" && url.pathname.match(/^\/v1\/text-to-speech\/([^/]+)$/);
      if (m) {
        const j = await readJson(req);
        const text = j.text || "";
        const voice = resolveVoice(decodeURIComponent(m[1]), text, url.searchParams.get("gender") || j.gender);
        const r = await synth(text, voice, j.voice_settings?.speed ?? j.speed ?? 1, true);
        res.setHeader("x-dhun-voice", voice);
        return send(res, 200, r.type, r.buf);
      }
      sendJson(res, 404, { error: "POST /v1/text-to-speech/:voice | GET /v1/voices | POST /tts | GET /voices" });
    } catch (e) {
      sendJson(res, 400, { error: String(e.message || e) });
    }
  }).listen(port, host, () => console.error(`Dhun Voices API on http://${host}:${port}${apiKey ? " (API key required)" : ""}`));
} else {
  let text = positional;
  if (!text && !process.stdin.isTTY) {
    text = "";
    for await (const c of process.stdin) text += c;
  }
  const out = flag("-o", flag("--out", "dhun.wav"));
  const wav = await speak(text, flag("--voice", "af_heart"), flag("--speed", 1));
  writeFileSync(out, wav);
  console.log(`Saved ${out} (${(wav.length / 1024).toFixed(0)} KB)`);
}
