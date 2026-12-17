#!/bin/sh
# Agent Factory wrapper para OpenClaw.
# Traduce el contrato de env de Agent Factory (MODEL_PROVIDER, MODEL_ID, *_API_KEY,
# TELEGRAM_BOT_TOKEN, OPENCLAW_GATEWAY_TOKEN, ...) a /data/.openclaw/openclaw.json.
# Solo /data es escribible en runtime (rootfs read-only, tmpfs /tmp).
set -eu

DATA_DIR="${DATA_DIR:-/data}"
export HOME="$DATA_DIR"
export OPENCLAW_HOME="$DATA_DIR"
export OPENCLAW_STATE_DIR="${OPENCLAW_STATE_DIR:-$DATA_DIR/.openclaw}"
export OPENCLAW_CONFIG_DIR="${OPENCLAW_CONFIG_DIR:-$DATA_DIR/.openclaw}"
export OPENCLAW_CONFIG_PATH="${OPENCLAW_CONFIG_PATH:-$OPENCLAW_CONFIG_DIR/openclaw.json}"
export OPENCLAW_WORKSPACE_DIR="${OPENCLAW_WORKSPACE_DIR:-$DATA_DIR/workspace}"
export OPENCLAW_GATEWAY_PORT="${OPENCLAW_GATEWAY_PORT:-18789}"
export TMPDIR="${TMPDIR:-/tmp}"

mkdir -p "$OPENCLAW_STATE_DIR" "$OPENCLAW_WORKSPACE_DIR" "$DATA_DIR/.config" "$DATA_DIR/.cache"

if [ -z "${MODEL_ID:-}" ]; then
  echo "af-entrypoint: MODEL_ID is required" >&2
  exit 1
fi

umask 077
node - <<'NODE'
const fs = require("node:fs");
const env = process.env;

const provider = env.MODEL_PROVIDER || "openai";
const model = env.MODEL_ID;
const agentId = env.AGENT_ID || "local";
const token = env.OPENCLAW_GATEWAY_TOKEN || `af-${agentId}`;

let baseUrl = "";
let apiKey = "";
let api = "openai-completions";
let headers = undefined;

switch (provider) {
  case "openrouter":
    baseUrl = env.OPENAI_BASE_URL || "https://openrouter.ai/api/v1";
    apiKey = env.OPENROUTER_API_KEY || "";
    break;
  case "deepseek":
    baseUrl = env.OPENAI_BASE_URL || "https://api.deepseek.com/v1";
    apiKey = env.DEEPSEEK_API_KEY || "";
    break;
  case "openai":
  case "credits":
    baseUrl = env.OPENAI_BASE_URL || "https://api.openai.com/v1";
    apiKey = env.OPENAI_API_KEY || "";
    break;
  case "google":
    baseUrl = "https://generativelanguage.googleapis.com/v1beta/openai";
    apiKey = env.GEMINI_API_KEY || "";
    break;
  case "anthropic":
    baseUrl = "https://api.anthropic.com";
    apiKey = env.ANTHROPIC_API_KEY || "";
    api = "anthropic-messages";
    break;
  case "opencode-go":
    baseUrl = env.OPENAI_BASE_URL || "https://opencode.ai/inference/go/openai/v1";
    apiKey = env.OPENCODE_API_KEY || env.OPENAI_API_KEY || "";
    headers = { "x-opencode-session": `af-${agentId}` };
    break;
  case "opencode-zen":
    baseUrl = env.OPENAI_BASE_URL || "https://opencode.ai/inference/openai/v1";
    apiKey = env.OPENCODE_API_KEY || env.OPENAI_API_KEY || "";
    headers = { "x-opencode-session": `af-${agentId}` };
    break;
  default:
    baseUrl = env.OPENAI_BASE_URL || "https://api.openai.com/v1";
    apiKey = env.OPENAI_API_KEY || "";
}

if (!apiKey) {
  console.error(`af-entrypoint: missing API key for provider ${provider}`);
  process.exit(1);
}

const providerConfig = {
  baseUrl,
  apiKey,
  api,
  models: [
    {
      id: model,
      name: model,
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 128000,
      maxTokens: 8192,
    },
  ],
};
if (headers) providerConfig.headers = headers;

const config = {
  gateway: {
    mode: "local",
    port: 18789,
    bind: "lan",
    auth: { mode: "token", token },
    // cloudflared corre con --network host y publica al gateway por 127.0.0.1:18789 en el host.
    // El tráfico entra por docker-proxy (IP del bridge de la red del agente) o loopback, y
    // agrega X-Forwarded-For: sin trustedProxies el gateway rechaza con proxy_attribution_required.
    trustedProxies: (env.OPENCLAW_TRUSTED_PROXIES || "127.0.0.1,::1,172.30.0.1")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    controlUi: {
      // El túnel de Cloudflare cambia de host; con token obligatorio aceptamos ese Origin.
      dangerouslyAllowHostHeaderOriginFallback: true,
    },
  },
  models: {
    mode: "merge",
    providers: { af: providerConfig },
  },
  agents: {
    defaults: {
      workspace: env.OPENCLAW_WORKSPACE_DIR || "/data/workspace",
      model: { primary: `af/${model}` },
    },
  },
};

if (env.TELEGRAM_BOT_TOKEN) {
  config.channels = {
    telegram: {
      enabled: true,
      botToken: env.TELEGRAM_BOT_TOKEN,
      // Dev/testing: responde a cualquier DM del bot propio. Endurecer a allowlist/pairing en prod.
      dmPolicy: "open",
      allowFrom: ["*"],
      groups: { "*": { requireMention: true } },
    },
  };
}

const path = env.OPENCLAW_CONFIG_PATH || "/data/.openclaw/openclaw.json";
fs.writeFileSync(path, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
NODE

if [ "$#" -gt 0 ]; then
  exec "$@"
fi
exec node openclaw.mjs gateway --bind lan --port 18789
