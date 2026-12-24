#!/usr/bin/env bash
# 공개용 AI 코치를 서버(Ubuntu, Caddy가 이미 있는 곳)에 올립니다. 다시 실행해도 안전합니다.
# 미리 있어야 하는 것: ~/cad-coach/app 에 이 폴더의 파일, ~/cad-coach/node 에 Node.js
# 키는 /etc/cad-coach.env 의 ANTHROPIC_API_KEY= 뒤에 넣습니다. 이 스크립트는 키를 다루지 않습니다.
set -euo pipefail
HOST="${1:?주소를 적어 주세요. 예: setup.sh cad.example.duckdns.org}"
DIR="$HOME/cad-coach"
export PATH="$DIR/node/bin:$PATH"
(cd "$DIR/app" && npm ci --omit=dev --no-audit --no-fund)

if ! sudo test -f /etc/cad-coach.env; then
  printf 'ANTHROPIC_API_KEY=\nCOACH_DAY_USD=2\nCOACH_MONTH_USD=20\n' | sudo tee /etc/cad-coach.env >/dev/null
fi
sudo chown root:root /etc/cad-coach.env && sudo chmod 600 /etc/cad-coach.env

sudo tee /etc/systemd/system/cad-coach.service >/dev/null <<EOF
[Unit]
Description=CAD Didimdol coach
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
DynamicUser=yes
StateDirectory=cad-coach
WorkingDirectory=/opt/cad-coach/app
EnvironmentFile=/etc/cad-coach.env
Environment=PORT=8790 COACH_BOOK=/var/lib/cad-coach/spent.json
ExecStart=/opt/cad-coach/node/bin/node public.mjs
Restart=always
RestartSec=5
# 옆에서 도는 다른 사이트에 폐를 끼치지 않도록 상한을 둡니다
MemoryMax=300M
CPUQuota=50%
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes

[Install]
WantedBy=multi-user.target
EOF
# 서비스는 홈 폴더를 볼 수 없으므로 /opt로 복사해 돌립니다
sudo mkdir -p /opt/cad-coach
sudo cp -rT "$DIR/app" /opt/cad-coach/app
[ -x /opt/cad-coach/node/bin/node ] || sudo cp -rT "$DIR/node" /opt/cad-coach/node
sudo chown -R root:root /opt/cad-coach
sudo chmod -R a+rX /opt/cad-coach

# 원래 있던 사이트 설정은 그대로 두고, 이 주소 한 묶음만 뒤에 붙입니다
if ! grep -q "^$HOST {" /etc/caddy/Caddyfile; then
  sudo cp -n /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-cad
  TRY="$(mktemp)"
  { cat /etc/caddy/Caddyfile; printf '\n# CAD 디딤돌 AI 코치 (app/server/setup.sh가 붙임)\n%s {\n\trequest_body {\n\t\tmax_size 200KB\n\t}\n\treverse_proxy 127.0.0.1:8790\n}\n' "$HOST"; } > "$TRY"
  caddy validate --adapter caddyfile --config "$TRY"
  sudo cp "$TRY" /etc/caddy/Caddyfile
  sudo systemctl reload caddy
fi
sudo systemctl daemon-reload
sudo systemctl enable cad-coach
sudo systemctl restart cad-coach
sleep 2
curl -fsS http://127.0.0.1:8790/health
echo
