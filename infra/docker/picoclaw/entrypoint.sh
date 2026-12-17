#!/bin/sh
# Agent Factory wrapper for PicoClaw.
# Translates the Agent Factory env contract (MODEL_PROVIDER, MODEL_ID, *_API_KEY,
# TELEGRAM_BOT_TOKEN, ...) into PicoClaw's /data/config.json on every start.
# Only /data is writable at runtime.
set -eu

DATA_DIR="${DATA_DIR:-/data}"
export HOME="$DATA_DIR"
export PICOCLAW_HOME="$DATA_DIR"
export PICOCLAW_CONFIG="$DATA_DIR/config.json"
export TMPDIR="${TMPDIR:-/tmp}"

mkdir -p "$DATA_DIR/workspace"

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

MODEL="${MODEL_ID:-}"
if [ -z "$MODEL" ]; then
  echo "af-entrypoint: MODEL_ID is required" >&2
  exit 1
fi

PROVIDER="${MODEL_PROVIDER:-openai}"
API_KEY=""
API_BASE="${OPENAI_BASE_URL:-}"

case "$PROVIDER" in
  openrouter)
    API_KEY="${OPENROUTER_API_KEY:-}"
    ;;
  deepseek)
    API_KEY="${DEEPSEEK_API_KEY:-}"
    ;;
  google)
    PROVIDER="gemini"
    API_KEY="${GEMINI_API_KEY:-}"
    API_BASE=""
    ;;
  anthropic)
    API_KEY="${ANTHROPIC_API_KEY:-}"
    API_BASE=""
    ;;
  openai)
    API_KEY="${OPENAI_API_KEY:-}"
    ;;
  opencode-go|opencode-zen)
    # OpenCode Go/Zen expose an OpenAI-compatible endpoint and require the
    # x-opencode-session header (PicoClaw doesn't send it by default).
    PROVIDER="openai"
    API_KEY="${OPENCODE_API_KEY:-${OPENAI_API_KEY:-}}"
    OPENCODE_SESSION_HEADER="${OPENCODE_SESSION_ID:-af-${AGENT_ID:-local}}"
    ;;
  credits)
    PROVIDER="openai"
    API_KEY="${OPENAI_API_KEY:-}"
    ;;
  *)
    API_KEY="${OPENAI_API_KEY:-}"
    ;;
esac

# Channel block (Telegram today; cli/none just runs the gateway without channels).
CHANNEL_JSON=""
SETTINGS_JSON=""
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ]; then
  ALLOW_JSON="[]"
  if [ -n "${TELEGRAM_ALLOWED_USERS:-}" ]; then
    ALLOW_JSON="$(printf '%s' "$TELEGRAM_ALLOWED_USERS" | awk -F',' 'BEGIN { printf "[" } { for (i = 1; i <= NF; i++) { gsub(/^[ \t]+|[ \t]+$/, "", $i); if ($i == "") continue; if (c++) printf ","; printf "\"%s\"", $i } } END { printf "]" }')"
  fi
  CHANNEL_JSON=", \"channel_list\": {\"telegram\": {\"enabled\": true, \"type\": \"telegram\", \"allow_from\": ${ALLOW_JSON}, \"settings\": {\"token\": \"$(json_escape "$TELEGRAM_BOT_TOKEN")\"}}}"
fi

API_BASE_JSON=""
if [ -n "$API_BASE" ]; then
  API_BASE_JSON=", \"api_base\": \"$(json_escape "$API_BASE")\""
fi

EXTRA_JSON=""
if [ -n "${OPENCODE_SESSION_HEADER:-}" ]; then
  EXTRA_JSON=", \"custom_headers\": {\"x-opencode-session\": \"$(json_escape "$OPENCODE_SESSION_HEADER")\"}"
fi

MODEL_JSON="$(json_escape "$MODEL")"
PROVIDER_JSON="$(json_escape "$PROVIDER")"
API_KEY_JSON="$(json_escape "$API_KEY")"

umask 077
cat > "$PICOCLAW_CONFIG" <<EOF
{
  "version": 3,
  "model_list": [
    {
      "model_name": "default",
      "provider": "${PROVIDER_JSON}",
      "model": "${MODEL_JSON}",
      "api_keys": ["${API_KEY_JSON}"]${API_BASE_JSON}${EXTRA_JSON}
    }
  ],
  "agents": {
    "defaults": {
      "workspace": "${DATA_DIR}/workspace",
      "restrict_to_workspace": true,
      "model_name": "default",
      "max_tokens": 8192
    }
  },
  "gateway": {
    "host": "0.0.0.0",
    "port": 18790,
    "log_level": "${PICOCLAW_LOG_LEVEL:-info}"
  }${CHANNEL_JSON}
}
EOF
chmod 600 "$PICOCLAW_CONFIG"

rm -f "$PICOCLAW_HOME/.picoclaw.pid"

if [ "$#" -gt 0 ]; then
  exec picoclaw "$@"
fi
if [ "${PICOCLAW_LAUNCHER:-0}" = "1" ]; then
  # Web console (Launcher) en :18800. Escucha en 0.0.0.0 dentro del contenedor:
  # el publish del host debe bindearse a 127.0.0.1 (o ir detrás de auth/HTTPS).
  exec picoclaw-launcher -console -public -no-browser
fi
exec picoclaw gateway
