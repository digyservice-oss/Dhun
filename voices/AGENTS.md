# Voice-over for your agents (no changes to the website)

Run the Zapplink Voices engine as a small API on **your own machine/server**. Agents then call it instead of
a paid TTS service. Nothing on zapplink.in changes.

## 1. Start the server
    cd voices/cli && npm install
    DHUN_API_KEY=choose-a-secret node dhun-tts.mjs --serve --port 8787      # Windows: see start-server.bat

- Default bind is `127.0.0.1` (this computer only). To reach it from another machine/cloud agent use
  `--host 0.0.0.0` **only** behind a firewall/HTTPS reverse proxy, and always set `DHUN_API_KEY`.
- Needs: Node 18+, `ffmpeg` (for MP3 output; WAV is returned if missing), `espeak-ng` (for Hindi voices).
- First run downloads the ~90 MB model once.

## 2. Endpoint agents call
    POST http://HOST:8787/v1/text-to-speech/<voice_id>
    headers: xi-api-key: <DHUN_API_KEY>   (or Authorization: Bearer <key>), content-type: application/json
    body:    { "text": "...", "voice_settings": { "speed": 1.0 } }
    reply:   audio/mpeg  (header x-dhun-voice = the voice actually used)
    GET  /v1/voices      -> list of voices
    GET  /health         -> { ok: true }

`<voice_id>` resolution:
1. One of our ids (`am_michael`, `hf_alpha`, ...; see `node dhun-tts.mjs --list`) is used as-is.
2. An id listed in `cli/voice-map.json` is mapped to the voice you choose (put your agents' old voice ids there).
3. Anything else is picked automatically from the text: Devanagari -> Hindi voice, otherwise English.
   Add `?gender=male` or `?gender=female` to steer it. Defaults: `DHUN_DEFAULT_EN`, `DHUN_DEFAULT_HI`.

Requests are processed one at a time (CPU bound); a ~30 s voice-over takes a few seconds on a normal PC.

## 3. Switch an agent over
Change only three things in the agent's TTS step: the URL (`http://HOST:8787/v1/text-to-speech/<voice_id>`),
the key (`DHUN_API_KEY`) and the voice id (or add it to `voice-map.json`). The response is an MP3 file.

Agents that can run shell commands can also skip the server:
    node voices/cli/dhun-tts.mjs "script text" --voice hm_omega -o voiceover.wav

## Where the agent runs matters
- Agent on the **same PC** as the server -> `http://localhost:8787` works.
- Agent in the **cloud** (hosted Claude session, n8n cloud, etc.) -> cannot see your PC's localhost. Run the
  server on a VPS (Hostinger VPS is fine; shared WordPress hosting cannot run Node) and use its HTTPS address.

Licence: Kokoro-82M, Apache-2.0 (commercial use allowed).

## VPS (cloud agents)
On a fresh Ubuntu VPS, as root:

    curl -fsSL https://raw.githubusercontent.com/digyservice-oss/Dhun/main/voices/deploy/vps-setup.sh | DOMAIN=voice.yourdomain.com bash

`DOMAIN` must already have an A record pointing at the VPS (gives automatic HTTPS). `BRANCH=<name>` deploys another branch.
It installs Node, ffmpeg, espeak-ng, runs the API as a systemd service on 127.0.0.1 behind Caddy, opens only ports 22/80/443,
and prints the base URL and a generated API key. Update later by re-running the same command.

## Adding voice-over to an existing Shorts pipeline
`voices/agents/add_voiceover.py` (stdlib + ffmpeg) takes the renderer's `script.json` and the rendered MP4 and
writes a new MP4 with narration. Set `DHUN_API_KEY` (and optionally `DHUN_API_URL`, `DHUN_VOICE`), then:

    python3 add_voiceover.py script.json short.mp4 short_vo.mp4 --voice hm_omega

Put a `"voiceover"` field in script.json written in Devanagari Hindi (English terms too: एनबीएफसी, एमएसएमई) for Hindi voices.
If narration would exceed 58 s it is sped up once automatically; if the video is shorter than the narration its last frame is held.
