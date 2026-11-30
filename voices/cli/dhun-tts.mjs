#!/usr/bin/env node
// Dhun Voices CLI + local HTTP API. Free, offline after first model download.
//
//   node dhun-tts.mjs "Hello world" --voice am_adam -o hello.wav
//   node dhun-tts.mjs --list
//   node dhun-tts.mjs --serve [--port 8787]      -> POST /tts {text, voice, speed} => audio/wav
//   echo "text from stdin" | node dhun-tts.mjs --voice af_heart -o out.wav

import { readFileSync, writeFileSync } from "node:fs";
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
  for (const v of catalog.voices) console.log(`${v.id.padEnd(12)} ${v.gender} ${v.accent}  ${v.tone.padEnd(24)} ${v.use}`);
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

async function speak(text, voice = "af_heart", speed = 1) {
  if (!text?.trim()) throw new Error("text is empty");
  if (!ids.has(voice)) throw new Error(`unknown voice "${voice}". Run --list`);
  const tts = await getTTS();
  const audio = await tts.generate(text, { voice, speed: Math.min(2, Math.max(0.5, Number(speed) || 1)) });
  return Buffer.from(await audio.toBlob().arrayBuffer());
}

if (has("--serve")) {
  const port = Number(flag("--port", 8787));
  createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (req.method === "GET" && req.url === "/voices") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(catalog.voices));
    }
    if (req.method === "POST" && req.url === "/tts") {
      try {
        let body = "";
        for await (const c of req) body += c;
        const { text, voice, speed } = JSON.parse(body || "{}");
        const wav = await speak(text, voice, speed);
        res.writeHead(200, { "content-type": "audio/wav", "content-length": wav.length });
        return res.end(wav);
      } catch (e) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: String(e.message || e) }));
      }
    }
    res.writeHead(404).end("POST /tts  |  GET /voices");
  }).listen(port, () => console.error(`Dhun Voices API on http://localhost:${port}  (POST /tts, GET /voices)`));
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
