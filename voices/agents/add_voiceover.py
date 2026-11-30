#!/usr/bin/env python3
"""Add an AI voice-over to a rendered Short. Standard library + ffmpeg only.

  DHUN_API_KEY=... python3 add_voiceover.py script.json short.mp4 short_vo.mp4 [--voice hm_omega]

script.json is the same file the renderer uses. For the narration it reads, in this order:
  1. "voiceover"  (best: plain English for English voices like af_sarah; Devanagari for Hindi voices)
  2. otherwise it is built from hook + each point (head + sub) + outro.
English voices (e.g. af_sarah) read English text; Hindi voices need Devanagari text. Roman "Hinglish" is read badly by both.

Env: DHUN_API_KEY (required), DHUN_API_URL (default https://voice.zapplink.in), DHUN_VOICE (default af_sarah)
Result: short_vo.mp4 = the original video + narration (video is extended/frozen if narration is longer,
narration is sped up automatically if it would exceed --max-seconds, default 58 for Shorts).
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, urllib.request, urllib.error

def narration(script):
    if script.get("voiceover"):
        return script["voiceover"].strip()
    parts = [script.get("hook", "")]
    for p in script.get("points", []):
        parts += [p.get("head", ""), p.get("sub", "")]
    parts.append(script.get("outro", ""))
    return ". ".join(x.strip().rstrip(".") for x in parts if x and x.strip()) + "."

def tts(text, voice, speed, url, key):
    req = urllib.request.Request(
        f"{url.rstrip('/')}/tts",
        data=json.dumps({"text": text, "voice": voice, "speed": speed, "format": "mp3"}).encode("utf-8"),
        headers={"content-type": "application/json", "authorization": f"Bearer {key}"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"voice API error {e.code}: {e.read()[:200]!r}")

def ffmpeg_bin():
    """ffmpeg from PATH, else the one bundled with `pip install imageio-ffmpeg` (sandboxes often lack ffprobe)."""
    exe = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        sys.exit("ffmpeg not found: run `pip install imageio-ffmpeg` or install ffmpeg")

FF = None

def duration(path):
    """Duration in seconds, parsed from `ffmpeg -i` (works without ffprobe)."""
    r = subprocess.run([FF, "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    if not m:
        sys.exit(f"cannot read duration of {path}")
    h, mi, se = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(se)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("script"); ap.add_argument("video"); ap.add_argument("out")
    ap.add_argument("--voice", default=os.environ.get("DHUN_VOICE", "af_sarah"))
    ap.add_argument("--max-seconds", type=float, default=58.0)
    a = ap.parse_args()
    global FF
    FF = ffmpeg_bin()
    key = os.environ.get("DHUN_API_KEY") or sys.exit("set DHUN_API_KEY")
    url = os.environ.get("DHUN_API_URL", "https://voice.zapplink.in")
    text = narration(json.load(open(a.script, encoding="utf-8")))
    print("narration:", text[:120].replace("\n", " "), "...", flush=True)

    with tempfile.TemporaryDirectory() as tmp:
        mp3 = os.path.join(tmp, "vo.mp3")
        speed = 1.0
        for _ in range(2):  # second pass only if too long for a Short
            open(mp3, "wb").write(tts(text, a.voice, speed, url, key))
            d = duration(mp3)
            print(f"voice-over {d:.1f}s at speed {speed:.2f}", flush=True)
            if d <= a.max_seconds or speed > 1.0:
                break
            speed = min(1.5, round(d / (a.max_seconds - 1), 2))
        vd = duration(a.video)
        # keep video length >= audio length (freeze last frame), pad audio with silence if shorter
        extra = max(0.0, d - vd + 0.3)
        vf = f"tpad=stop_mode=clone:stop_duration={extra:.2f}" if extra > 0 else "null"
        subprocess.run([FF, "-y", "-loglevel", "error", "-i", a.video, "-i", mp3,
                        "-filter_complex", f"[0:v]{vf}[v];[1:a]apad[a]", "-map", "[v]", "-map", "[a]",
                        "-t", f"{max(vd, d + 0.3):.2f}", "-c:v", "libx264", "-preset", "veryfast", "-threads", "1", "-crf", "26", "-pix_fmt", "yuv420p",  # low memory: sandboxes have ~1 GB
                        
                        "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", a.out], check=True)
    print("wrote", a.out, f"({duration(a.out):.1f}s)")

if __name__ == "__main__":
    main()
