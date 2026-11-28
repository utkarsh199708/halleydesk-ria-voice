#!/bin/bash
# Runs on the demo VM as root at every boot (GCE startup script).
#   First boot:    installs Node.js 22 and Caddy, fetches the application from the project's bucket, and starts the
#                  server in demo mode behind https.
#   Later boots:   starts the services; when the bucket holds a different version (deploy-demo.sh was run again),
#                  installs it and keeps the address, the data key and the passwords.
#   Every night:   at 3 AM India time the sample data is wiped and made fresh, so the sample customers are always
#                  the same number of days from expiry (the recorded voice was made for those) and yesterday's
#                  practice calls are gone. The accounts and their passwords stay the same.
# Demo mode: sample data, simulated calls, nobody is dialled and nothing is sent.
set -uo pipefail
# Everything runs inside main(), piped through tee at the bottom of this file: the script
# then waits for tee, so the last lines (the address and the sign-in details) are never lost.
main() {

MD=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MD/$1"; }
say() { echo "HALLEYDESK: $*"; }
fail() { say "SETUP FAILED: $*"; exit 1; }

HD=/opt/halleydesk
APP=$HD/app
DATA=/var/lib/halleydesk
ENVF=/etc/halleydesk.env
LOGIN=/root/halleydesk-demo-login.txt
export DEBIAN_FRONTEND=noninteractive

BUCKET=$(md instance/attributes/hd-bucket) || fail "no hd-bucket attribute"
OBJECTS=$(md instance/attributes/hd-objects 2>/dev/null | tr '+' ' ') || OBJECTS=
[ -n "$OBJECTS" ] || OBJECTS=$(md instance/attributes/hd-object) || fail "no hd-objects attribute"
VERSION=$(md instance/attributes/hd-version 2>/dev/null) || VERSION=1
RUN=$(md instance/attributes/hd-run 2>/dev/null) || RUN=none
IP=$(md instance/network-interfaces/0/access-configs/0/external-ip) || fail "no external address"
HOSTNAME_PUBLIC="$(echo "$IP" | tr . -).sslip.io"
randpw() { local p=; while [ ${#p} -lt 18 ]; do p="$p$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9')"; done; echo "${p:0:18}"; }

# ---------------------------------------------------------------- the machine, once
if [ ! -f $HD/.base ]; then
  say "first boot: preparing the machine"
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  for i in 1 2 3; do apt-get update -y && break; sleep 10; done
  apt-get install -y curl ca-certificates xz-utils openssl python3 caddy || fail "apt packages"
  systemctl stop caddy || true
  if ! command -v node >/dev/null || ! node -v | grep -q '^v22\.'; then
    if curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs && node -v | grep -q '^v22\.'; then
      say "Node.js $(node -v) installed from NodeSource"
    else
      V=v22.12.0
      curl -fsSL "https://nodejs.org/dist/$V/node-$V-linux-x64.tar.xz" -o /tmp/node.tar.xz || fail "Node.js download"
      tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 || fail "Node.js unpack"
      say "Node.js $(node -v) installed from nodejs.org"
    fi
  fi
  id halley >/dev/null 2>&1 || useradd --system --home-dir $HD --shell /usr/sbin/nologin halley
  mkdir -p $HD "$DATA"
  chown halley:halley $HD "$DATA"
  touch $HD/.base
fi

# ---------------------------------------------------------------- the application, when its version changed
NEWAPP=no
if [ "$(cat $HD/.version 2>/dev/null)" != "$VERSION" ] || [ ! -d "$APP/node_modules" ]; then
  say "installing application version $VERSION"
  rm -rf /tmp/hd-fetch "$APP.new"; mkdir -p /tmp/hd-fetch "$APP.new"
  TOKEN=$(md instance/service-accounts/default/token | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])') || fail "no service-account token"
  for o in $OBJECTS; do
    curl -fsS -H "Authorization: Bearer $TOKEN" "https://storage.googleapis.com/storage/v1/b/$BUCKET/o/$o?alt=media" -o "/tmp/hd-fetch/$o" || fail "could not read gs://$BUCKET/$o"
  done
  tar -xzf /tmp/hd-fetch/halleydesk-app.tgz -C "$APP.new" || fail "application unpack"
  if ls /tmp/hd-fetch/halleydesk-voice.tar.part-* >/dev/null 2>&1; then
    cat /tmp/hd-fetch/halleydesk-voice.tar.part-* | tar -xf - -C "$APP.new/web-src" || fail "voice pack unpack"
    say "recorded voice pack: $(find "$APP.new/web-src/voice" -name '*.ogg' | wc -l) recordings"
  fi
  chown -R halley:halley "$APP.new"
  ( cd "$APP.new" && runuser -u halley -- env HOME=$HD npm ci --no-audit --no-fund ) || fail "npm ci"
  ( cd "$APP.new" && runuser -u halley -- env HOME=$HD npm run build:web ) || fail "web build"
  systemctl stop halleydesk 2>/dev/null || true
  rm -rf "$APP.old"; [ -d "$APP" ] && mv "$APP" "$APP.old"
  mv "$APP.new" "$APP" && rm -rf "$APP.old" /tmp/hd-fetch
  echo "$VERSION" > $HD/.version
  NEWAPP=yes
fi

# ---------------------------------------------------------------- settings (kept between versions)
WIPE=no
if [ ! -f "$ENVF" ]; then
  ( umask 077; {
    echo "DEMO=true"; echo "APP_ENV=development"; echo "PORT=8080"; echo "HOST=127.0.0.1"; echo "TRUST_PROXY=1"
    echo "DATA_DIR=$DATA"; echo "PUBLIC_URL=https://$HOSTNAME_PUBLIC"; echo "DATA_KEY=$(openssl rand -base64 32)"; echo "LOG_LEVEL=info"
  } > "$ENVF" )
fi
if ! grep -q '^DEMO_TEAM_PASSWORD=' "$ENVF"; then
  # fixed passwords, so the nightly fresh start does not change them; data made with other passwords goes
  {
    echo "BOOTSTRAP_ADMIN_EMAIL=admin@demo.invalid"; echo "BOOTSTRAP_ADMIN_PASSWORD=$(randpw)"
    echo "DEMO_TEAM_PASSWORD=$(randpw)"; echo "DEMO_KEEP_PASSWORDS=true"
  } >> "$ENVF"
  WIPE=yes
  rm -f $HD/.last-run
fi
chown root:halley "$ENVF"; chmod 640 "$ENVF"
envval() { grep "^$1=" "$ENVF" | head -1 | cut -d= -f2-; }
( umask 077; {
  echo "Administrator:  admin@demo.invalid  password: $(envval BOOTSTRAP_ADMIN_PASSWORD)"
  echo "Sample team:    deepa@demo.invalid, kowsalya@demo.invalid (renewal desk), vasanth@demo.invalid, arun@demo.invalid (POSP)  password: $(envval DEMO_TEAM_PASSWORD)"
  echo "The sample data is made fresh every night at 3 AM India time; these passwords stay the same."
} > "$LOGIN" )

# ---------------------------------------------------------------- services
cat > /etc/systemd/system/halleydesk.service <<UNIT
[Unit]
Description=Halley Desk Renewal Voice (demo mode)
After=network-online.target
Wants=network-online.target

[Service]
User=halley
Group=halley
WorkingDirectory=$APP
EnvironmentFile=$ENVF
Environment=HOME=$HD
ExecStart=$APP/node_modules/.bin/tsx deploy/demo.ts
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
cat > /usr/local/sbin/halleydesk-fresh <<FRESH
#!/bin/bash
# The demo's fresh start: the sample data is wiped and made again. Accounts keep their passwords (they come from
# $ENVF). Run by halleydesk-fresh.timer every night, or by hand: sudo halleydesk-fresh
systemctl stop halleydesk
find "$DATA" -mindepth 1 -delete
systemctl start halleydesk
FRESH
chmod 755 /usr/local/sbin/halleydesk-fresh
cat > /etc/systemd/system/halleydesk-fresh.service <<UNIT
[Unit]
Description=Halley Desk demo: fresh sample data

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/halleydesk-fresh
UNIT
cat > /etc/systemd/system/halleydesk-fresh.timer <<UNIT
[Unit]
Description=Halley Desk demo: fresh sample data every night at 3 AM India time

[Timer]
OnCalendar=*-*-* 21:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable halleydesk caddy halleydesk-fresh.timer >/dev/null 2>&1
systemctl start halleydesk-fresh.timer

if [ "$WIPE" = yes ]; then systemctl stop halleydesk 2>/dev/null || true; find "$DATA" -mindepth 1 -delete; fi
if [ "$NEWAPP" = yes ] || [ "$WIPE" = yes ]; then systemctl restart halleydesk; else systemctl start halleydesk; fi || fail "service start"
for i in $(seq 1 90); do curl -fsS http://127.0.0.1:8080/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:8080/healthz >/dev/null 2>&1 || { journalctl -u halleydesk -n 40 --no-pager; fail "the server did not answer on port 8080"; }
say "server is up on port 8080 (version $(cat $HD/.version))"

# ---------------------------------------------------------------- https in front
write_caddy() { # $1 = site address
  cat > /etc/caddy/Caddyfile <<CADDY
$1 {
	@events path /api/events
	handle @events {
		reverse_proxy 127.0.0.1:8080 {
			flush_interval -1
		}
	}
	handle {
		encode zstd gzip
		reverse_proxy 127.0.0.1:8080
	}
}
CADDY
}
PUBLIC=$(envval PUBLIC_URL)
if [ ! -f $HD/.installed ]; then
  write_caddy "$HOSTNAME_PUBLIC"
  systemctl restart caddy
  ok=no
  for i in $(seq 1 45); do
    if curl -fsS --resolve "$HOSTNAME_PUBLIC:443:127.0.0.1" "https://$HOSTNAME_PUBLIC/healthz" >/dev/null 2>&1; then ok=yes; break; fi
    sleep 4
  done
  if [ "$ok" != yes ]; then
    # no certificate could be fetched: serve plain http on the address instead of nothing at all
    say "https certificate not ready after 3 minutes; falling back to http"
    PUBLIC="http://$IP"
    sed -i "s#^PUBLIC_URL=.*#PUBLIC_URL=$PUBLIC#" "$ENVF"
    write_caddy "http://$IP"
    systemctl restart caddy halleydesk
    for i in $(seq 1 30); do curl -fsS "http://127.0.0.1/healthz" -H "Host: $IP" >/dev/null 2>&1 && break; sleep 2; done
  fi
  touch $HD/.installed
else
  systemctl start caddy
fi

# ---------------------------------------------------------------- report (the sign-in details once per deployment)
if [ "$(cat $HD/.last-run 2>/dev/null)" != "$RUN" ]; then
  say "LOGIN-BEGIN"
  sed 's/^/HALLEYDESK-LOGIN: /' "$LOGIN"
  say "LOGIN-END"
  echo "$RUN" > $HD/.last-run
fi
say "READY $PUBLIC run=$RUN"
}

main 2>&1 | tee -a /var/log/halleydesk-setup.log
rc=${PIPESTATUS[0]}
sleep 2
exit "$rc"
