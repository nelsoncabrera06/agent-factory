#!/data/data/com.termux/files/usr/bin/sh
# Detiene el worker de Agent Factory en Termux.
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR" || exit 1

if [ -f worker.pid ]; then
  PID="$(cat worker.pid)"
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID"
    echo "worker detenido (pid $PID)"
  else
    echo "worker no estaba corriendo (pid $PID obsoleto)"
  fi
  rm -f worker.pid
else
  echo "no hay worker.pid"
fi
