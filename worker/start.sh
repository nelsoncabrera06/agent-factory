#!/data/data/com.termux/files/usr/bin/sh
# Arranca el worker de Agent Factory en background (Termux / POCO X3).
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR" || exit 1

termux-wake-lock 2>/dev/null || true

if [ -f worker.pid ] && kill -0 "$(cat worker.pid)" 2>/dev/null; then
  echo "worker ya está corriendo (pid $(cat worker.pid))"
  exit 0
fi

nohup node .worker-dist/worker/worker.js >> worker.log 2>&1 &
echo $! > worker.pid
echo "worker iniciado (pid $(cat worker.pid)) · logs: $DIR/worker.log"
