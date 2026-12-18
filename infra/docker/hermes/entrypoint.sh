#!/bin/sh
# Agent Factory wrapper para Hermes Agent.
# Traduce MODEL_PROVIDER / MODEL_ID / *_API_KEY / TELEGRAM_BOT_TOKEN al config.yaml de Hermes
# (/opt/data/config.yaml) y luego delega en el entrypoint oficial (s6-overlay).
set -eu

export HERMES_HOME="${HERMES_HOME:-/opt/data}"
export HERMES_WRITE_SAFE_ROOT="${HERMES_WRITE_SAFE_ROOT:-/opt/data}"
mkdir -p "$HERMES_HOME" "$HERMES_HOME/workspace" "$HERMES_HOME/.cache" 2>/dev/null || true

MODEL_ID_V="${MODEL_ID:-}"
PROVIDER_V=""
BASE_URL_V=""
API_KEY_V=""
CONFIG_PROVIDER=""

case "${MODEL_PROVIDER:-openai}" in
  openrouter)
    export OPENROUTER_API_KEY="${OPENROUTER_API_KEY:-${OPENAI_API_KEY:-}}"
    CONFIG_PROVIDER="openrouter"; BASE_URL_V="${OPENAI_BASE_URL:-https://openrouter.ai/api/v1}"; API_KEY_V="$OPENROUTER_API_KEY" ;;
  deepseek)
    export DEEPSEEK_API_KEY="${DEEPSEEK_API_KEY:-${OPENAI_API_KEY:-}}"
    CONFIG_PROVIDER="deepseek"; BASE_URL_V="${OPENAI_BASE_URL:-https://api.deepseek.com/v1}"; API_KEY_V="$DEEPSEEK_API_KEY" ;;
  google)
    export GEMINI_API_KEY="${GEMINI_API_KEY:-${OPENAI_API_KEY:-}}"
    CONFIG_PROVIDER="gemini"; BASE_URL_V=""; API_KEY_V="$GEMINI_API_KEY" ;;
  anthropic)
    CONFIG_PROVIDER="anthropic"; BASE_URL_V=""; API_KEY_V="${ANTHROPIC_API_KEY:-}" ;;
  openai)
    export OPENAI_API_KEY="${OPENAI_API_KEY:-}"
    CONFIG_PROVIDER="custom"; BASE_URL_V="${OPENAI_BASE_URL:-https://api.openai.com/v1}"; API_KEY_V="$OPENAI_API_KEY" ;;
  opencode-go)
    export OPENCODE_GO_API_KEY="${OPENCODE_API_KEY:-${OPENAI_API_KEY:-}}"
    CONFIG_PROVIDER="opencode-go"; BASE_URL_V="https://opencode.ai/zen/go/v1"; API_KEY_V="$OPENCODE_GO_API_KEY" ;;
  opencode-zen)
    export OPENCODE_ZEN_API_KEY="${OPENCODE_API_KEY:-${OPENAI_API_KEY:-}}"
    CONFIG_PROVIDER="opencode-zen"; BASE_URL_V="https://opencode.ai/zen/v1"; API_KEY_V="$OPENCODE_ZEN_API_KEY" ;;
  credits)
    CONFIG_PROVIDER="custom"; BASE_URL_V="${OPENAI_BASE_URL:-}"; API_KEY_V="${OPENAI_API_KEY:-}" ;;
  *)
    CONFIG_PROVIDER="custom"; BASE_URL_V="${OPENAI_BASE_URL:-}"; API_KEY_V="${OPENAI_API_KEY:-}" ;;
esac

if [ -z "$MODEL_ID_V" ]; then
  echo "af-entrypoint: MODEL_ID is required" >&2
  exit 1
fi

# Dev/testing: aceptar DMs de cualquier usuario del bot propio (igual que ZeroClaw/OpenClaw en dev).
export GATEWAY_ALLOW_ALL_USERS="${GATEWAY_ALLOW_ALL_USERS:-true}"

umask 077
cat > "$HERMES_HOME/config.yaml" <<YAML
model:
  default: "${MODEL_ID_V}"
  provider: "${CONFIG_PROVIDER}"
YAML
if [ -n "$BASE_URL_V" ]; then
  printf '  base_url: "%s"\n' "$BASE_URL_V" >> "$HERMES_HOME/config.yaml"
fi
if [ -n "$API_KEY_V" ]; then
  printf '  api_key: "%s"\n' "$API_KEY_V" >> "$HERMES_HOME/config.yaml"
fi
chmod 600 "$HERMES_HOME/config.yaml" 2>/dev/null || true

# Delega en el entrypoint oficial (dispatcher s6-overlay) con los args del CMD.
if [ "$#" -gt 0 ]; then
  exec /opt/hermes/docker/entrypoint-dispatch.sh "$@"
fi
exec /opt/hermes/docker/entrypoint-dispatch.sh gateway run
