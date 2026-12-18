#!/bin/sh
# Agent Factory wrapper for ZeroClaw.
# Traduce el contrato de env de Agent Factory (MODEL_PROVIDER, MODEL_ID, *_API_KEY,
# TELEGRAM_BOT_TOKEN, ...) a /data/.zeroclaw/config.toml (schema_version = 4) en cada arranque.
# Solo /data es escribible en runtime.
set -eu

DATA_DIR="${DATA_DIR:-/data}"
export HOME="$DATA_DIR"
export ZEROCLAW_CONFIG_DIR="${ZEROCLAW_CONFIG_DIR:-$DATA_DIR/.zeroclaw}"
export ZEROCLAW_DATA_DIR="${ZEROCLAW_DATA_DIR:-$DATA_DIR/data}"
export TMPDIR="${TMPDIR:-/tmp}"

mkdir -p "$ZEROCLAW_CONFIG_DIR" "$ZEROCLAW_DATA_DIR" "$DATA_DIR/workspace"
WEB_DIST_DIR="${ZEROCLAW_WEB_DIST_DIR:-/usr/share/zeroclawlabs/web/dist}"
GATEWAY_HOST="${ZEROCLAW_GATEWAY_HOST:-0.0.0.0}"

# Escapa un string para TOML (comillas y backslashes).
toml_escape() {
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
  opencode-go|opencode-zen)
    API_KEY="${OPENCODE_API_KEY:-${OPENAI_API_KEY:-}}"
    [ -n "$API_BASE" ] || API_BASE="https://opencode.ai/inference/go/openai/v1"
    if [ "$PROVIDER" = "opencode-zen" ]; then
      API_BASE="https://opencode.ai/inference/openai/v1"
    fi
    PROVIDER="custom"
    ;;
  openrouter)
    API_KEY="${OPENROUTER_API_KEY:-}"
    [ -n "$API_BASE" ] || API_BASE="https://openrouter.ai/api/v1"
    PROVIDER="custom"
    ;;
  deepseek)
    API_KEY="${DEEPSEEK_API_KEY:-}"
    [ -n "$API_BASE" ] || API_BASE="https://api.deepseek.com/v1"
    PROVIDER="custom"
    ;;
  openai|credits)
    API_KEY="${OPENAI_API_KEY:-}"
    [ -n "$API_BASE" ] || API_BASE="https://api.openai.com/v1"
    PROVIDER="custom"
    ;;
  google)
    API_KEY="${GEMINI_API_KEY:-}"
    [ -n "$API_BASE" ] || API_BASE="https://generativelanguage.googleapis.com/v1beta/openai"
    PROVIDER="custom"
    ;;
  anthropic)
    API_KEY="${ANTHROPIC_API_KEY:-}"
    ;;
  *)
    API_KEY="${OPENAI_API_KEY:-}"
    [ -n "$API_BASE" ] || API_BASE="https://api.openai.com/v1"
    PROVIDER="custom"
    ;;
esac

if [ -z "$API_KEY" ]; then
  echo "af-entrypoint: missing API key for provider ${MODEL_PROVIDER:-openai}" >&2
  exit 1
fi

# Bloque del proveedor. opencode-go usa un endpoint OpenAI-compatible: custom + native_tools.
# ZeroClaw agrega x-opencode-session solo para hosts opencode.ai; lo forzamos igual con AGENT_ID.
PROVIDER_FAMILY="$PROVIDER"
PROVIDER_ALIAS="default"
EXTRA_PROVIDER=""
if [ "$PROVIDER" = "custom" ]; then
  EXTRA_PROVIDER="$EXTRA_PROVIDER
uri = \"$(toml_escape "$API_BASE")\"
native_tools = true"
fi
if [ "$MODEL_PROVIDER" = "opencode-go" ] || [ "$MODEL_PROVIDER" = "opencode-zen" ]; then
  EXTRA_PROVIDER="$EXTRA_PROVIDER

[providers.models.${PROVIDER_FAMILY}.${PROVIDER_ALIAS}.extra_headers]
x-opencode-session = \"af-${AGENT_ID:-local}\""
fi

# Canal Telegram (opcional) + autorización por peer group.
CHANNELS_LINE=""
TELEGRAM_BLOCK=""
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ]; then
  CHANNELS_LINE="
channels = [\"telegram.home\"]"
  TELEGRAM_BLOCK="
[channels.telegram.home]
enabled = true
bot_token = \"$(toml_escape "$TELEGRAM_BOT_TOKEN")\"

[peer_groups.default]
channel = \"telegram\"
agents = [\"default\"]
external_peers = [\"*\"]
"
fi

umask 077
cat > "$ZEROCLAW_CONFIG_DIR/config.toml" <<EOF
schema_version = 4

[providers.models.${PROVIDER_FAMILY}.${PROVIDER_ALIAS}]
model = "$(toml_escape "$MODEL")"
api_key = "$(toml_escape "$API_KEY")"${EXTRA_PROVIDER}

[agents.default]
enabled = true
model_provider = "${PROVIDER_FAMILY}.${PROVIDER_ALIAS}"
risk_profile = "default"
runtime_profile = "default"${CHANNELS_LINE}

[agents.default.workspace]
path = "${DATA_DIR}/workspace"

[risk_profiles.default]

[runtime_profiles.default]

[gateway]
host = "$(toml_escape "$GATEWAY_HOST")"
port = 42617
allow_public_bind = true
require_pairing = true
web_dist_dir = "$(toml_escape "$WEB_DIST_DIR")"
${TELEGRAM_BLOCK}
EOF
chmod 600 "$ZEROCLAW_CONFIG_DIR/config.toml"

if [ "$#" -gt 0 ]; then
  exec zeroclaw "$@"
fi
exec zeroclaw daemon
