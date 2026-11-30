#!/usr/bin/env bash
# Zapplink Voices - one-shot setup for a fresh Ubuntu 22.04/24.04 VPS (Hostinger KVM etc.). Run as root.
#
#   curl -fsSL https://raw.githubusercontent.com/digyservice-oss/Dhun/main/voices/deploy/vps-setup.sh | \
#     DOMAIN=voice.example.com bash
#
# DOMAIN (optional): a (sub)domain whose A record already points to this VPS -> automatic HTTPS via Caddy.
# BRANCH (optional): git branch to deploy (default main). API_KEY (optional): else a random one is generated.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
DOMAIN="${DOMAIN:-}"; BRANCH="${BRANCH:-main}"; PORT=8787
APP=/opt/dhun

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ffmpeg espeak-ng ufw openssl ca-certificates
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

id dhun >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin dhun
if [ -d "$APP/.git" ]; then git -C "$APP" fetch origin "$BRANCH" && git -C "$APP" checkout -q "$BRANCH" && git -C "$APP" reset -q --hard "origin/$BRANCH"
else git clone --depth 1 --branch "$BRANCH" https://github.com/digyservice-oss/Dhun.git "$APP"; fi
chown -R dhun:dhun "$APP"
( cd "$APP/voices/cli" && sudo -u dhun env ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm install --no-audit --no-fund )

ENVF=/etc/dhun.env
if [ ! -f "$ENVF" ]; then
  KEY="${API_KEY:-$(openssl rand -hex 24)}"
  printf 'DHUN_API_KEY=%s\n' "$KEY" > "$ENVF"; chmod 600 "$ENVF"
fi

cat > /etc/systemd/system/dhun-voices.service <<UNIT
[Unit]
Description=Zapplink Voices TTS API
After=network-online.target
[Service]
User=dhun
WorkingDirectory=$APP/voices/cli
EnvironmentFile=$ENVF
Environment=HOME=/home/dhun
ExecStart=/usr/bin/node dhun-tts.mjs --serve --host 127.0.0.1 --port $PORT
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload && systemctl enable --now dhun-voices
systemctl restart dhun-voices

ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null

if [ -n "$DOMAIN" ]; then
  apt-get install -y caddy
  printf '%s {\n  reverse_proxy 127.0.0.1:%s\n}\n' "$DOMAIN" "$PORT" > /etc/caddy/Caddyfile
  systemctl restart caddy
  BASE="https://$DOMAIN"
else
  BASE="(no DOMAIN given: API listens on 127.0.0.1:$PORT only; re-run with DOMAIN=... for HTTPS)"
fi

echo "Waiting for the API (first start downloads the ~90 MB model)..."
for i in $(seq 1 60); do curl -fs "http://127.0.0.1:$PORT/health" >/dev/null && break; sleep 3; done
echo
echo "== Done =="
echo "Base URL : $BASE"
echo "Endpoint : $BASE/v1/text-to-speech/<voice_id>   (header: xi-api-key: <key>)"
echo "API key  : $(grep DHUN_API_KEY $ENVF | cut -d= -f2)"
echo "Logs     : journalctl -u dhun-voices -f"
