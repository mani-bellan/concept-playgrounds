#!/usr/bin/env bash
# Kafka Kitchen: one-command lab setup for macOS and Linux (and Windows inside WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/kafka/labs/setup.sh | bash
#
# Run it from an empty folder to download the labs into ./kafka-labs, or from inside the labs
# folder to set up that copy. It starts a Confluent Kafka broker in Docker, creates a Python
# environment with the client, and checks that Python can reach Kafka. Safe to run again.
#
# Options: --system  install the client into the current Python instead of .venv (used by Codespaces)
set -euo pipefail

REPO="mani-bellan/concept-playgrounds"
REF="${KITCHEN_REF:-main}"
DIR="${KITCHEN_DIR:-kafka-labs}"
SYSTEM=0
MOVED=""
[ "${1:-}" = "--system" ] && SYSTEM=1

say() { printf '\033[1;38;5;209m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$1"; [ -n "${2:-}" ] && printf '  %s\n' "$2"; exit 1; }

echo
echo "  Kafka Kitchen · lab setup"
echo

# 1. The labs: use this folder if it holds them, otherwise download them.
if [ -f check.py ] && [ -f docker-compose.yml ]; then
  ok "Using the labs in $(pwd)"
elif [ -f "$DIR/check.py" ]; then
  cd "$DIR"
  MOVED="$DIR"
  ok "Using the labs in $(pwd)"
else
  command -v curl >/dev/null || fail "curl is needed to download the labs."
  say "Downloading the labs into ./$DIR"
  mkdir -p "$DIR"
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$REF" | tar -xz -C "$DIR" --strip-components=3 "concept-playgrounds-$REF/kafka/labs"
  cd "$DIR"
  MOVED="$DIR"
  ok "Downloaded the labs to $(pwd)"
fi

# 2. Docker, running, with Compose.
command -v docker >/dev/null || fail "Docker isn't installed." "Install Docker Desktop from https://docs.docker.com/get-started/get-docker/ and run this again."
if ! docker info >/dev/null 2>&1; then
  say "Waiting for Docker to start…"
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 2; done
  # In a Codespace, Docker-in-Docker can pick legacy iptables on hosts whose kernel lacks its nat table, and dockerd
  # then never starts. Switch to iptables-nft and start the daemon ourselves.
  if ! docker info >/dev/null 2>&1 && [ "$SYSTEM" = 1 ] && command -v dockerd >/dev/null && ! pgrep -x dockerd >/dev/null; then
    say "Starting Docker inside the Codespace…"
    if [ -x /usr/sbin/iptables-nft ]; then
      sudo update-alternatives --set iptables /usr/sbin/iptables-nft >/dev/null
      sudo update-alternatives --set ip6tables /usr/sbin/ip6tables-nft >/dev/null
    fi
    sudo sh -c 'dockerd >/tmp/kitchen-dockerd.log 2>&1 &'
    for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
    docker info >/dev/null 2>&1 || tail -n 20 /tmp/kitchen-dockerd.log
  fi
  docker info >/dev/null 2>&1 || fail "Docker is installed but not running." "Start Docker Desktop, wait for it to say it's running, then run this again."
fi
docker compose version >/dev/null 2>&1 || fail "Docker Compose isn't available." "Update Docker Desktop; it includes 'docker compose'."
ok "Docker is running"

# 3. Port 9092 must be free, unless it's our own broker.
if ! docker ps --format '{{.Names}}' | grep -qx kitchen-broker && (exec 3<>/dev/tcp/127.0.0.1/9092) 2>/dev/null; then
  fail "Something else is already using port 9092." "Stop the other Kafka (or whatever uses that port) and run this again."
fi

# 4. Start the broker and wait until it's healthy, or reuse a healthy one from any copy of the labs.
healthy() { docker ps --filter name='^kitchen-broker$' --filter health=healthy --format '{{.Names}}' | grep -q .; }
if ! healthy; then
  say "Starting Kafka (the first time downloads about 1 GB, so give it a few minutes)…"
  docker rm -f kitchen-broker >/dev/null 2>&1 || true  # a stopped broker from an older copy of the labs
  if ! out=$(docker compose up -d --wait 2>&1); then
    printf '%s\n' "$out" | tail -15
    fail "Kafka didn't start." "The lines above say why. Run 'docker compose up -d --wait' in $(pwd) to try again."
  fi
fi
ok "Kafka is running on localhost:9092"

# 5. Python 3.9+ with the Confluent client.
PY=""
for p in python3 python; do
  if command -v "$p" >/dev/null && "$p" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then PY="$p"; break; fi
done
[ -n "$PY" ] || fail "Python 3.9 or newer isn't installed." "Install it from https://www.python.org/downloads/ and run this again."
if [ "$SYSTEM" = 1 ]; then
  "$PY" -m pip install -q --disable-pip-version-check -r requirements.txt
else
  [ -x .venv/bin/python ] || "$PY" -m venv .venv
  PY=.venv/bin/python
  "$PY" -m pip install -q --disable-pip-version-check -r requirements.txt
fi
ok "Python client installed ($("$PY" -c 'import confluent_kafka; print("confluent-kafka", confluent_kafka.__version__)'))"

# 6. Prove Python can reach Kafka.
"$PY" -c 'from kitchen import admin, require_kafka; require_kafka(); print("\033[1;32m✓\033[0m Python can talk to Kafka:", len(admin().list_topics(timeout=10).brokers), "broker")'

echo
echo "  The kitchen is open. Next:"
[ -z "$MOVED" ] || echo "    cd $MOVED"
[ "$SYSTEM" = 1 ] || echo "    source .venv/bin/activate"
echo "    open lab0_setup.py, fill in the TODOs, then run:  python check.py 0"
echo "  When you're done for the day:  docker compose down"
echo
