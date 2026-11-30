# Zapplink Voices

24 handpicked (20 English + 4 Hindi), **free & open-source** text-to-speech voices in different tones
(narrator, news, calm, motivational, cinematic…). Web page + CLI + local HTTP API.
Engine: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0). Text never leaves your device.

## Web page
The site lives in `docs/` (static files, no build step). Serve it locally (needed to load `voices.json`):

    cd docs && python3 -m http.server 8000     # open http://localhost:8000

**GitHub Pages:** Settings → Pages → Source: *Deploy from a branch* → branch + folder `/docs`. HD voices run in the browser (WASM, ~90 MB model cached after first use).
"Instant" mode uses your device's built-in voices (good for Hindi).

## Terminal / Claude / workflows
    cd cli && npm install
    node dhun-tts.mjs "Hello" --voice am_adam -o hello.wav
    node dhun-tts.mjs --list
    node dhun-tts.mjs --serve --port 8787        # POST /tts {text,voice,speed} -> audio/wav, GET /voices

Behind a proxy: run with `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21).

## Files
- `docs/voices.json` – the 20 voices (single source of truth for web + CLI)
- `docs/samples/` – pre-rendered previews (mp3)
- `cli/dhun-tts.mjs` – CLI + HTTP API

License: Apache-2.0.

## Commercial use
Engine and all 24 voices come from Kokoro-82M, released under **Apache-2.0**, which allows commercial use
(YouTube, LinkedIn, Facebook, client work) with no limits or fees. Keep the Apache-2.0 notice when redistributing the code.
Hindi: voices `hf_alpha, hf_beta, hm_omega, hm_psi`; the CLI/API needs `espeak-ng` installed for Hindi text.
In the web page, Hindi HD talks to the local API (`node voices/cli/dhun-tts.mjs --serve`); "Instant" mode covers Hindi in the browser without it.

Designed by @Digy Service.
