import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { decryptSecret } from "./crypto";
import { gatewayTokenFor, generateAgentConfig } from "./config-generator";
import { CHANNELS, DEPLOY_STEPS, HARNESSES, PROVIDERS, type ChannelId, type HarnessId } from "./catalog";

const execFileAsync = promisify(execFile);

const TERMUX_HERMES_FINGERPRINT = "C572 B5FD D1A2 9CCF A9A9 12B6 840B 0848 E139 156D";
const ZEROCLAW_VERSION = "v0.9.1";
const ZEROCLAW_URL =
  "https://github.com/zeroclaw-labs/zeroclaw/releases/download/v0.9.1/zeroclaw-aarch64-unknown-linux-musl.tar.gz";
const ZEROCLAW_ARM64_SHA256 = "fa489ca807cd731157b66f736d5107e56544f3c01167689bb48163e3dfe82c8b";
const PICOCLAW_VERSION = "v0.3.1";
const PICOCLAW_URL =
  "https://github.com/sipeed/picoclaw/releases/download/v0.3.1/picoclaw_Linux_arm64.tar.gz";
const PICOCLAW_ARM64_SHA256 = "e78ab0de05d000698ff8b32458e71cb3134e52e9eaf540e3323a72e9914de060";
const OPENCLAW_VERSION = "2026.12.14";
const TERMUX_ZEROCLAW_PORT = 42617;
const TERMUX_PICOCLAW_PORT = 18790;
const TERMUX_PICOCLAW_WEB_PORT = 18800;
const TERMUX_OPENCLAW_PORT = 18789;

/**
 * Nodo "Termux" del homelab: Xiaomi POCO X3 NFC (aarch64, 6 GB RAM) con Android + Termux sin root.
 * No hay Docker. Cada harness corre nativo en procesos background con termux-wake-lock:
 *  - Hermes: repo APT oficial de Nous Research (hermes-agent aarch64).
 *  - ZeroClaw: binario estático musl aarch64 + web dist + entrypoint.sh (sin túnel).
 *  - PicoClaw: binario Go aarch64 ejecutado vía termux-chroot + entrypoint.sh.
 *  - OpenClaw: paquete npm openclaw (Node.js de Termux) + entrypoint.sh.
 * La config/datos de cada agente queda aislada en ./data y el env se genera con el
 * mismo contrato que Docker/homelab (generateAgentConfig).
 *
 * Variables:
 *   TERMUX_SSH_HOST  alias/IP de ~/.ssh/config (default: "pepe" = 192.168.0.106:8022)
 *   TERMUX_SSH_KEY   ruta a clave privada (opcional)
 *   TERMUX_SSH_PORT  puerto SSH (opcional, si no está en ~/.ssh/config)
 *   TERMUX_DIR       directorio remoto base (default: $HOME/agent-factory)
 */
function termuxHost(): string {
  return process.env.TERMUX_SSH_HOST || "pepe";
}

function termuxRoot(): string {
  return (process.env.TERMUX_DIR || "$HOME/agent-factory").replace(/\/+$/, "");
}

export function termuxAgentDir(agent: Pick<Agent, "id">): string {
  return `${termuxRoot()}/${agent.id}`;
}

function sshArgs(remoteCmd: string): string[] {
  const args: string[] = [];
  const key = process.env.TERMUX_SSH_KEY;
  if (key) args.push("-i", key);
  if (process.env.TERMUX_SSH_PORT) args.push("-p", process.env.TERMUX_SSH_PORT);
  args.push(
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "LogLevel=ERROR",
    termuxHost(),
    remoteCmd
  );
  return args;
}

export async function runTermuxSsh(
  remoteCmd: string,
  timeoutMs = 60_000
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  // Worker corriendo en el propio POCO (Termux): ejecuta local en vez de SSH a sí mismo.
  const isLocal = process.env.TERMUX_LOCAL === "1";
  try {
    const { stdout, stderr } = await execFileAsync(isLocal ? "sh" : process.env.SSH_BIN || "ssh", isLocal ? ["-c", remoteCmd] : sshArgs(remoteCmd), {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, stdout: String(stdout), stderr: String(stderr) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: string | number };
    const detail =
      [err.stderr, err.stdout].filter(Boolean).join("\n").trim() ||
      (err.code === "ENOENT" ? `No se encontró el binario ${isLocal ? "sh" : "ssh"}` : err.message) ||
      "Error ejecutando comando";
    return { ok: false, stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? ""), error: detail.slice(-1500) };
  }
}

function base64(s: string): string {
  return Buffer.from(s, "utf8").toString("base64");
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Convierte el envFile (KEY=value) en exports de shell seguros para `set -a; . af-env.sh`. */
function toShellEnv(envFile: string): string {
  return (
    envFile
      .split("\n")
      .filter((line) => line.includes("="))
      .map((line) => {
        const i = line.indexOf("=");
        const k = line.slice(0, i);
        const v = line.slice(i + 1);
        return `export ${k}=${shellQuote(v)}`;
      })
      .join("\n") + "\n"
  );
}

async function addEvent(agentId: string, level: string, message: string) {
  await prisma.agentEvent.create({ data: { agentId, level, message } });
}

async function writeRemoteFile(dir: string, name: string, content: string, mode = "600"): Promise<void> {
  const target = `${dir}/${name}`;
  const res = await runTermuxSsh(
    `printf '%s' '${base64(content)}' | base64 -d > "${target}" && chmod ${mode} "${target}"`,
    30_000
  );
  if (!res.ok) throw new Error(`No se pudo escribir ${target} en el Termux: ${res.error ?? "error SSH"}`);
}

// ---------------------------------------------------------------------------
// Hermes
// ---------------------------------------------------------------------------

function hermesProviderConfig(providerId: string, apiKey: string): { configProvider: string; baseUrl?: string; envKey: string } {
  switch (providerId) {
    case "openrouter":
      return { configProvider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", envKey: "OPENROUTER_API_KEY" };
    case "deepseek":
      return { configProvider: "deepseek", baseUrl: "https://api.deepseek.com/v1", envKey: "DEEPSEEK_API_KEY" };
    case "google":
      return { configProvider: "gemini", envKey: "GEMINI_API_KEY" };
    case "anthropic":
      return { configProvider: "anthropic", envKey: "ANTHROPIC_API_KEY" };
    case "opencode-go":
      return { configProvider: "opencode-go", baseUrl: "https://opencode.ai/zen/go/v1", envKey: "OPENCODE_GO_API_KEY" };
    case "opencode-zen":
      return { configProvider: "opencode-zen", baseUrl: "https://opencode.ai/zen/v1", envKey: "OPENCODE_ZEN_API_KEY" };
    case "openai":
      return { configProvider: "custom", baseUrl: "https://api.openai.com/v1", envKey: "OPENAI_API_KEY" };
    default: {
      const def = PROVIDERS[providerId as keyof typeof PROVIDERS] as { baseUrl?: string } | undefined;
      const baseUrl = def?.baseUrl;
      if (apiKey) return { configProvider: "custom", baseUrl, envKey: "OPENAI_API_KEY" };
      return { configProvider: "custom", baseUrl, envKey: "OPENAI_API_KEY" };
    }
  }
}

function buildHermesConfig(agent: Agent): { configYaml: string; envFile: string } {
  const apiKey = agent.modelProvider === "credits" ? "" : decryptSecret(agent.apiKeyEnc);
  const channelToken = decryptSecret(agent.channelTokenEnc);
  const prov = hermesProviderConfig(agent.modelProvider, apiKey);
  const lines = [
    "model:",
    `  default: ${JSON.stringify(agent.modelId)}`,
    `  provider: ${JSON.stringify(prov.configProvider)}`,
  ];
  if (prov.baseUrl) lines.push(`  base_url: ${JSON.stringify(prov.baseUrl)}`);

  const env: Record<string, string> = {
    GATEWAY_ALLOW_ALL_USERS: "true",
  };
  if (apiKey) env[prov.envKey] = apiKey;
  if (agent.channel === "telegram") env.TELEGRAM_BOT_TOKEN = channelToken;
  else if (agent.channel === "discord") env.DISCORD_BOT_TOKEN = channelToken;

  const envFile =
    Object.entries(env)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n") + "\n";

  return { configYaml: lines.join("\n") + "\n", envFile };
}

async function ensureHermesInstalled(): Promise<void> {
  const cmd = `set -e
command -v pkg >/dev/null 2>&1 || { echo "no es Termux (falta pkg)"; exit 1; }
command -v curl >/dev/null 2>&1 || pkg install -y curl >/dev/null
command -v gpg >/dev/null 2>&1 || pkg install -y gnupg >/dev/null
KEYDIR="$PREFIX/etc/apt/keyrings"
KEYFILE="$KEYDIR/hermes-agent.asc"
LISTFILE="$PREFIX/etc/apt/sources.list.d/hermes-agent.list"
mkdir -p "$KEYDIR"
if [ ! -f "$KEYFILE" ]; then
  curl -fsSL https://hermes-assets.nousresearch.com/releases/termux/canary/key.asc -o "$KEYFILE"
fi
FP="$(gpg --show-keys --with-fingerprint "$KEYFILE" 2>/dev/null | sed -n '2p' | tr -d ' ' || true)"
if [ "$FP" != "${TERMUX_HERMES_FINGERPRINT.replace(/ /g, "")}" ]; then
  echo "fingerprint inesperado: $FP (esperado ${TERMUX_HERMES_FINGERPRINT.replace(/ /g, "")})"; exit 1
fi
if [ ! -f "$LISTFILE" ]; then
  printf '%s\\n' "deb [signed-by=$KEYFILE] https://hermes-assets.nousresearch.com/releases/termux/canary hermes-canary main" > "$LISTFILE"
fi
if ! command -v hermes >/dev/null 2>&1; then
  pkg update >/dev/null 2>&1 || true
  pkg install -y hermes-agent >/dev/null
fi
# El plugin de Telegram instala python-telegram-bot en runtime con uv y en Android falla
# (intenta compilar jiter/Rust). Lo preinstalamos en el venv del paquete, que ya trae sus wheels.
UV="$PREFIX/lib/hermes-agent/tools/uv/data/data/com.termux/files/usr/bin/uv"
PY="$PREFIX/lib/hermes-agent/venv/bin/python"
if [ -x "$UV" ] && [ -x "$PY" ]; then
  "$UV" pip install --python "$PY" python-telegram-bot >/dev/null 2>&1 || true
fi
hermes --version
`;
  const res = await runTermuxSsh(cmd, 10 * 60_000);
  if (!res.ok) {
    throw new Error(`No se pudo instalar Hermes en Termux: ${(res.error ?? res.stderr ?? "").slice(-800)}`);
  }
}

function hermesScripts(): Record<string, { content: string; mode: string }> {
  return {
    "run.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
export HERMES_HOME="$BASE/data"
mkdir -p "$HERMES_HOME" "$HERMES_HOME/logs"
exec hermes "$@"
`,
    },
    "start.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
if [ -f "$BASE/agent.pid" ] && kill -0 "$(cat "$BASE/agent.pid")" 2>/dev/null; then
  exit 0
fi
rm -f "$BASE/agent.pid"
export HERMES_HOME="$BASE/data"
mkdir -p "$HERMES_HOME/logs"
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
nohup hermes gateway run >> "$HERMES_HOME/logs/gateway.log" 2>&1 < /dev/null &
echo $! > "$BASE/agent.pid"
`,
    },
    "stop.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
if [ -f "$BASE/agent.pid" ]; then
  PID="$(cat "$BASE/agent.pid")"
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    I=0
    while kill -0 "$PID" 2>/dev/null && [ "$I" -lt 15 ]; do
      sleep 1
      I=$((I + 1))
    done
    kill -9 "$PID" 2>/dev/null || true
  fi
  rm -f "$BASE/agent.pid"
fi
`,
    },
  };
}

async function waitGatewayRunning(dir: string, timeoutMs = 60_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runTermuxSsh(
      `if [ -f "${dir}/agent.pid" ] && kill -0 "$(cat "${dir}/agent.pid")" 2>/dev/null; then echo RUNNING; fi`,
      15_000
    );
    if (res.ok && res.stdout.includes("RUNNING")) return true;
    await new Promise((r) => setTimeout(r, 2500));
  }
  return false;
}

async function verifyHermesReply(dir: string, timeoutMs = 180_000): Promise<{ ok: boolean; output: string }> {
  const res = await runTermuxSsh(
    `cd "${dir}" && sh ./run.sh chat -Q -q "Responde exactamente: OK" 2>&1 | tail -n 20`,
    timeoutMs
  );
  const out = (res.stdout + "\n" + res.stderr).trim();
  return { ok: res.ok && /OK/.test(out) && !/Traceback|KeyboardInterrupt/.test(out), output: out.slice(-1000) };
}

async function launchHermesDeploy(agent: Agent, dir: string): Promise<void> {
  const agentId = agent.id;
  const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.hermes;
  const { configYaml, envFile } = buildHermesConfig(agent);
  await writeRemoteFile(dir, ".env", envFile, "600");
  await writeRemoteFile(`${dir}/data`, "config.yaml", configYaml, "600");
  await writeRemoteFile(`${dir}/data`, ".env", envFile, "600");
  for (const [name, def] of Object.entries(hermesScripts())) {
    await writeRemoteFile(dir, name, def.content, def.mode);
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 2 } });

  if (agent.channel === "whatsapp") {
    await addEvent(agentId, "warn", "WhatsApp no está cableado en el deploy Termux; el gateway queda solo CLI/web por ahora.");
  }

  await addEvent(agentId, "info", "Instalando/verificando Hermes Agent (repo APT oficial Termux aarch64)…");
  try {
    await ensureHermesInstalled();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(agentId, "error", msg);
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 3 } });

  await addEvent(agentId, "info", `Arrancando gateway Hermes (${harness.name}) con datos en ${dir}/data …`);
  const start = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; sh "${dir}/start.sh"`, 30_000);
  if (!start.ok) {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(agentId, "error", `No se pudo iniciar Hermes en Termux: ${start.error ?? "error desconocido"}`);
    return;
  }

  const running = await waitGatewayRunning(dir, 60_000);
  if (!running) {
    const logs = await runTermuxSsh(`tail -n 40 "${dir}/data/logs/gateway.log" 2>/dev/null || true`, 15_000);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(
      agentId,
      "error",
      `Hermes arrancó en Termux pero el gateway no quedó vivo a tiempo. Últimos logs:\n${(logs.stdout || "").slice(-1000)}`
    );
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 4 } });

  await addEvent(agentId, "info", `Verificando respuesta real del modelo ${PROVIDERS[agent.modelProvider]?.name ?? agent.modelProvider} (${agent.modelId})…`);
  const verify = await verifyHermesReply(dir, 180_000);
  if (!verify.ok) {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(
      agentId,
      "error",
      `El gateway quedó vivo pero el modelo no respondió la prueba. Salida:\n${verify.output || "(vacía)"}`
    );
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 5 } });

  const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.hermes;
  await prisma.agent.update({
    where: { id: agentId },
    data: { status: "running", deployStep: steps.length, webUrl: null, pairingCode: null },
  });
  await addEvent(
    agentId,
    "success",
    `Agente "${agent.name}" online en Termux (${termuxHost()} · POCO X3 sin root) · Hermes gateway vivo + respuesta del modelo OK · HERMES_HOME=${dir}/data · canal ${CHANNELS[agent.channel as ChannelId]?.name ?? agent.channel}.`
  );
}

// ---------------------------------------------------------------------------
// Nativo (ZeroClaw / PicoClaw / OpenClaw): env compartido + entrypoint + scripts
// ---------------------------------------------------------------------------

function buildNativeScripts(harness: "zeroclaw" | "picoclaw" | "openclaw", port: number): Record<string, { content: string; mode: string }> {
  const tunnelScript = {
    mode: "755",
    content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
if [ -f "$BASE/tunnel.pid" ] && kill -0 "$(cat "$BASE/tunnel.pid")" 2>/dev/null; then
  exit 0
fi
rm -f "$BASE/tunnel.pid" "$BASE/tunnel.log"
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
nohup cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:${port} > "$BASE/tunnel.log" 2>&1 < /dev/null &
echo $! > "$BASE/tunnel.pid"
`,
  };
  if (harness === "zeroclaw") {
    return {
      "run.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE="$(CDPATH= cd -- "$BASE/.." && pwd)/_cache"
set -a
. "$BASE/af-env.sh"
set +a
export DATA_DIR="$BASE/data"
export HOME="$BASE/data"
export ZEROCLAW_CONFIG_DIR="$DATA_DIR/.zeroclaw"
export ZEROCLAW_DATA_DIR="$DATA_DIR/data"
export ZEROCLAW_WEB_DIST_DIR="$CACHE/zeroclaw/web/dist"
export ZEROCLAW_GATEWAY_HOST="127.0.0.1"
export TMPDIR="$BASE/tmp"
export PATH="$CACHE/zeroclaw:$PATH"
# Android/Termux (SELinux) bloquea hardlink(), que ZeroClaw usa al guardar config.toml
# al pairar. Sin pairing el gateway acepta al webchat directo (URL trycloudflare aleatoria).
export ZEROCLAW_gateway__require_pairing=false
mkdir -p "$ZEROCLAW_CONFIG_DIR" "$ZEROCLAW_DATA_DIR" "$DATA_DIR/workspace" "$TMPDIR"
if [ "\${1:-}" = "daemon" ]; then
  shift
  exec termux-chroot sh "$BASE/entrypoint.sh" daemon "$@"
fi
exec termux-chroot "$CACHE/zeroclaw/zeroclaw" "$@"
`,
      },
      "start.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
if [ -f "$BASE/agent.pid" ] && kill -0 "$(cat "$BASE/agent.pid")" 2>/dev/null; then
  exit 0
fi
rm -f "$BASE/agent.pid"
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
nohup sh "$BASE/run.sh" daemon > "$BASE/agent.log" 2>&1 < /dev/null &
echo $! > "$BASE/agent.pid"
`,
      },
      "stop.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
for NAME in tunnel agent; do
  PIDFILE="$BASE/$NAME.pid"
  if [ -f "$PIDFILE" ]; then
    PID="$(cat "$PIDFILE")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" 2>/dev/null || true
      I=0
      while kill -0 "$PID" 2>/dev/null && [ "$I" -lt 15 ]; do
        sleep 1
        I=$((I + 1))
      done
      kill -9 "$PID" 2>/dev/null || true
    fi
    rm -f "$PIDFILE"
  fi
done
`,
      },
      "tunnel.sh": tunnelScript,
    };
  }

  if (harness === "picoclaw") {
    return {
      "run.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE="$(CDPATH= cd -- "$BASE/.." && pwd)/_cache"
set -a
. "$BASE/af-env.sh"
set +a
export DATA_DIR="$BASE/data"
export HOME="$BASE/data"
export PICOCLAW_HOME="$DATA_DIR"
export PICOCLAW_CONFIG="$DATA_DIR/config.json"
export TMPDIR="$BASE/tmp"
export PATH="$CACHE/picoclaw:$PATH"
mkdir -p "$DATA_DIR/workspace" "$TMPDIR"
exec termux-chroot sh "$BASE/entrypoint.sh" gateway "$@"
`,
      },
      "start.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE="$(CDPATH= cd -- "$BASE/.." && pwd)/_cache"
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
if [ ! -f "$BASE/agent.pid" ] || ! kill -0 "$(cat "$BASE/agent.pid")" 2>/dev/null; then
  rm -f "$BASE/agent.pid"
  nohup sh "$BASE/run.sh" > "$BASE/agent.log" 2>&1 < /dev/null &
  echo $! > "$BASE/agent.pid"
fi
if [ ! -f "$BASE/launcher.pid" ] || ! kill -0 "$(cat "$BASE/launcher.pid")" 2>/dev/null; then
  rm -f "$BASE/launcher.pid"
  mkdir -p "$BASE/data"
  nohup env HOME="$BASE/data" PICOCLAW_HOME="$BASE/data" PICOCLAW_CONFIG="$BASE/data/config.json" PATH="$CACHE/picoclaw:$PATH" termux-chroot "$CACHE/picoclaw/picoclaw-launcher" -console -no-browser -host 127.0.0.1 -port ${TERMUX_PICOCLAW_WEB_PORT} "$BASE/data/config.json" > "$BASE/launcher.log" 2>&1 < /dev/null &
  echo $! > "$BASE/launcher.pid"
fi
`,
      },
      "stop.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
for NAME in tunnel launcher agent; do
  PIDFILE="$BASE/$NAME.pid"
  if [ -f "$PIDFILE" ]; then
    PID="$(cat "$PIDFILE")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" 2>/dev/null || true
      I=0
      while kill -0 "$PID" 2>/dev/null && [ "$I" -lt 15 ]; do
        sleep 1
        I=$((I + 1))
      done
      kill -9 "$PID" 2>/dev/null || true
    fi
    rm -f "$PIDFILE"
  fi
done
`,
      },
      "tunnel.sh": tunnelScript,
    };
  }

  // openclaw
  return {
    "run.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE="$(CDPATH= cd -- "$BASE/.." && pwd)/_cache"
set -a
. "$BASE/af-env.sh"
set +a
export DATA_DIR="$BASE/data"
export HOME="$BASE/data"
export OPENCLAW_HOME="$DATA_DIR"
export OPENCLAW_STATE_DIR="$DATA_DIR/.openclaw"
export OPENCLAW_CONFIG_DIR="$DATA_DIR/.openclaw"
export OPENCLAW_CONFIG_PATH="$DATA_DIR/.openclaw/openclaw.json"
export OPENCLAW_WORKSPACE_DIR="$DATA_DIR/workspace"
export OPENCLAW_GATEWAY_PORT="${TERMUX_OPENCLAW_PORT}"
export OPENCLAW_TRUSTED_PROXIES="127.0.0.1,::1"
export TMPDIR="$BASE/tmp"
mkdir -p "$OPENCLAW_STATE_DIR" "$OPENCLAW_WORKSPACE_DIR" "$DATA_DIR/.config" "$DATA_DIR/.cache" "$TMPDIR"
exec sh "$BASE/entrypoint.sh" node "$CACHE/openclaw/node_modules/openclaw/openclaw.mjs" gateway --bind loopback --port "${TERMUX_OPENCLAW_PORT}" "$@"
`,
    },
    "start.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
if [ -f "$BASE/agent.pid" ] && kill -0 "$(cat "$BASE/agent.pid")" 2>/dev/null; then
  exit 0
fi
rm -f "$BASE/agent.pid"
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
nohup sh "$BASE/run.sh" >> "$BASE/agent.log" 2>&1 < /dev/null &
echo $! > "$BASE/agent.pid"
`,
    },
    "stop.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
for NAME in tunnel agent; do
  PIDFILE="$BASE/$NAME.pid"
  if [ -f "$PIDFILE" ]; then
    PID="$(cat "$PIDFILE")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" 2>/dev/null || true
      I=0
      while kill -0 "$PID" 2>/dev/null && [ "$I" -lt 15 ]; do
        sleep 1
        I=$((I + 1))
      done
      kill -9 "$PID" 2>/dev/null || true
    fi
    rm -f "$PIDFILE"
  fi
done
`,
    },
    "tunnel.sh": tunnelScript,
  };
}

async function ensureZeroClawInstalled(): Promise<void> {
  const cache = `${termuxRoot()}/_cache`;
  const cmd = `set -e
CACHE="${cache}"
mkdir -p "$CACHE"
ZC="$CACHE/zeroclaw"
if [ ! -x "$ZC/zeroclaw" ] || [ ! -d "$ZC/web/dist" ]; then
  cd "$CACHE"
  rm -rf zeroclaw.tmp zeroclaw.tar.gz
  wget -q -T 60 -O zeroclaw.tar.gz ${shellQuote(ZEROCLAW_URL)}
  echo "${ZEROCLAW_ARM64_SHA256}  zeroclaw.tar.gz" | sha256sum -c -
  mkdir -p zeroclaw.tmp
  tar -xzf zeroclaw.tar.gz -C zeroclaw.tmp
  rm -f zeroclaw.tar.gz
  rm -rf zeroclaw
  mv zeroclaw.tmp zeroclaw
fi
chmod +x "$ZC/zeroclaw" 2>/dev/null || true
"$ZC/zeroclaw" --version 2>/dev/null || true
`;
  const res = await runTermuxSsh(cmd, 10 * 60_000);
  if (!res.ok) {
    throw new Error(`No se pudo instalar ZeroClaw en Termux: ${(res.error ?? "").slice(-800)}`);
  }
}

async function ensurePicoClawInstalled(): Promise<void> {
  const cache = `${termuxRoot()}/_cache`;
  const cmd = `set -e
CACHE="${cache}"
mkdir -p "$CACHE"
PC="$CACHE/picoclaw"
if [ ! -x "$PC/picoclaw" ]; then
  cd "$CACHE"
  rm -rf picoclaw.tmp picoclaw.tar.gz
  wget -q -T 60 -O picoclaw.tar.gz ${shellQuote(PICOCLAW_URL)}
  echo "${PICOCLAW_ARM64_SHA256}  picoclaw.tar.gz" | sha256sum -c -
  mkdir -p picoclaw.tmp
  tar -xzf picoclaw.tar.gz -C picoclaw.tmp
  rm -f picoclaw.tar.gz
  rm -rf picoclaw
  mv picoclaw.tmp picoclaw
fi
chmod +x "$PC/picoclaw" 2>/dev/null || true
command -v termux-chroot >/dev/null 2>&1 || { echo "falta termux-chroot (pkg install termux-tools)"; exit 1; }
`;
  const res = await runTermuxSsh(cmd, 10 * 60_000);
  if (!res.ok) {
    throw new Error(`No se pudo instalar PicoClaw en Termux: ${(res.error ?? "").slice(-800)}`);
  }
}

async function ensureOpenClawInstalled(): Promise<void> {
  const cache = `${termuxRoot()}/_cache`;
  const cmd = `set -e
CACHE="${cache}"
mkdir -p "$CACHE/openclaw"
if [ ! -f "$CACHE/openclaw/node_modules/openclaw/openclaw.mjs" ]; then
  command -v npm >/dev/null 2>&1 || { echo "falta node/npm en Termux (pkg install nodejs)"; exit 1; }
  cd "$CACHE/openclaw"
  npm install --prefix "$CACHE/openclaw" --no-fund --no-audit --loglevel=error openclaw@${OPENCLAW_VERSION}
fi
node -e "console.log('openclaw listo en', process.argv[1])" "$CACHE/openclaw/node_modules/openclaw/openclaw.mjs"
`;
  const res = await runTermuxSsh(cmd, 20 * 60_000);
  if (!res.ok) {
    throw new Error(`No se pudo instalar OpenClaw (npm) en Termux: ${(res.error ?? "").slice(-800)}`);
  }
}

async function ensureCloudflaredInstalled(): Promise<void> {
  const res = await runTermuxSsh(
    `command -v cloudflared >/dev/null 2>&1 || pkg install -y cloudflared >/dev/null 2>&1; command -v cloudflared && cloudflared --version`,
    5 * 60_000
  );
  if (!res.ok) {
    throw new Error(`No se pudo instalar cloudflared en Termux: ${(res.error ?? "").slice(-600)}`);
  }
}

async function startTermuxTunnel(dir: string): Promise<void> {
  await runTermuxSsh(`sh "${dir}/tunnel.sh"`, 30_000);
}

async function urlResponds(url: string, timeoutMs = 8000): Promise<boolean> {
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "agent-factory-tunnel-check" },
    });
    // Cualquier respuesta HTTP real del origen/túnel (< 500) sirve; 530/502 = túnel aún no listo.
    return res.status > 0 && res.status < 500;
  } catch {
    return false;
  }
}

async function waitTermuxTunnelUrl(dir: string, timeoutMs = 150_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  let candidate: string | null = null;
  while (Date.now() < deadline) {
    if (!candidate) {
      const res = await runTermuxSsh(`cat "${dir}/tunnel.log" 2>/dev/null || true`, 15_000);
      const m = (res.stdout + "\n" + res.stderr).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) candidate = m[0];
    }
    if (candidate) {
      // No alcanza con que cloudflared imprima la URL: esperar DNS + handshake + respuesta real.
      if (await urlResponds(candidate)) return candidate;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

async function readTermuxZeroClawPairingCode(dir: string): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const res = await runTermuxSsh(`sh "${dir}/run.sh" gateway get-paircode --new 2>&1 || true`, 20_000);
    const m = (res.stdout + "\n" + res.stderr).match(/X-Pairing-Code:\s*([A-Za-z0-9_-]+)/);
    if (m?.[1]) return m[1];
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

export async function refreshTermuxZeroClawPairingCode(agent: Agent): Promise<string | null> {
  if (agent.region !== "homelab-termux" || agent.harness !== "zeroclaw") return null;
  const dir = termuxAgentDir(agent);
  const code = await readTermuxZeroClawPairingCode(dir);
  if (code) {
    await prisma.agent.update({ where: { id: agent.id }, data: { pairingCode: code } }).catch(() => {});
  }
  return code;
}

async function waitHttpHealthy(url: string, timeoutMs = 180_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runTermuxSsh(
      `wget -q -T 5 -O /dev/null ${shellQuote(url)} 2>/dev/null && echo OK || echo NO`,
      15_000
    );
    if (res.ok && res.stdout.includes("OK")) return true;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return false;
}

/** Token estable del canal Pico de PicoClaw (lo usa el launcher web para el chat). */
function picoclawPicoToken(agent: Pick<Agent, "id">): string {
  return createHash("sha256")
    .update(`picoclaw-pico:${agent.id}:${process.env.APP_SECRET ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

/** Agrega el canal "pico" al config.json que genera el entrypoint de PicoClaw (sin él el launcher no puede chat). */
export function patchPicoclawEntrypoint(src: string, agent: Pick<Agent, "id">): string {
  const token = picoclawPicoToken(agent);
  let out = src;
  const picoLine = `PICO_JSON='"pico": {"enabled": true, "type": "pico", "settings": {"token": "'"${token}"'"}}'\n`;
  out = out.replace('CHANNEL_JSON=""\n', picoLine + 'CHANNEL_JSON=""\n');
  out = out.replace(
    '\\"settings\\": {\\"token\\": \\"$(json_escape "$TELEGRAM_BOT_TOKEN")\\"}}}',
    '\\"settings\\": {\\"token\\": \\"$(json_escape "$TELEGRAM_BOT_TOKEN")\\"}}, ${PICO_JSON}}'
  );
  out = out.replace(
    'fi\n\nAPI_BASE_JSON=""',
    'fi\nif [ -z "$CHANNEL_JSON" ]; then\n  CHANNEL_JSON=", \\"channel_list\\": {${PICO_JSON}}"\nfi\n\nAPI_BASE_JSON=""'
  );
  return out;
}

async function launchNativeDeploy(agent: Agent, dir: string): Promise<void> {
  const agentId = agent.id;
  const harnessId = agent.harness as "zeroclaw" | "picoclaw" | "openclaw";
  const harness = HARNESSES[harnessId];
  const port =
    harnessId === "zeroclaw" ? TERMUX_ZEROCLAW_PORT : harnessId === "picoclaw" ? TERMUX_PICOCLAW_PORT : TERMUX_OPENCLAW_PORT;
  const webPort = harnessId === "picoclaw" ? TERMUX_PICOCLAW_WEB_PORT : port;

  const bundle = generateAgentConfig({ ...agent, opencodeEnabled: false });
  const entrypointRaw = await readFile(path.resolve(process.cwd(), `infra/docker/${harnessId}/entrypoint.sh`), "utf8");
  const entrypoint = harnessId === "picoclaw" ? patchPicoclawEntrypoint(entrypointRaw, agent) : entrypointRaw;
  const scripts = buildNativeScripts(harnessId, webPort);

  await writeRemoteFile(dir, ".env", bundle.envFile + "\n", "600");
  await writeRemoteFile(dir, "af-env.sh", toShellEnv(bundle.envFile), "600");
  await writeRemoteFile(dir, "entrypoint.sh", entrypoint, "755");
  for (const [name, def] of Object.entries(scripts)) {
    await writeRemoteFile(dir, name, def.content, def.mode);
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 2 } });

  if (agent.channel === "whatsapp") {
    await addEvent(agentId, "warn", "WhatsApp no está cableado en el deploy Termux; se usa Telegram/CLI.");
  }

  if (harnessId === "zeroclaw") {
    await addEvent(agentId, "info", `Instalando/verificando ZeroClaw ${ZEROCLAW_VERSION} (binario estático aarch64) en _cache/…`);
    try {
      await ensureZeroClawInstalled();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", msg);
      return;
    }
  } else if (harnessId === "picoclaw") {
    await addEvent(agentId, "info", `Instalando/verificando PicoClaw ${PICOCLAW_VERSION} (binario Go aarch64) en _cache/…`);
    try {
      await ensurePicoClawInstalled();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", msg);
      return;
    }
  } else {
    await addEvent(agentId, "info", `Instalando/verificando OpenClaw ${OPENCLAW_VERSION} con npm (Node.js de Termux) en _cache/… (puede tardar unos minutos)`);
    try {
      await ensureOpenClawInstalled();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", msg);
      return;
    }
  }
  await addEvent(agentId, "info", "Verificando/instalando cloudflared (túnel para la web UI)…");
  try {
    await ensureCloudflaredInstalled();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(agentId, "error", msg);
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 3 } });

  await addEvent(agentId, "info", `Arrancando ${harness.name} nativo en Termux con datos en ${dir}/data …`);
  const start = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; sh "${dir}/start.sh"`, 30_000);
  if (!start.ok) {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(agentId, "error", `No se pudo iniciar ${harness.name} en Termux: ${start.error ?? "error desconocido"}`);
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 4 } });

  const healthy = await waitHttpHealthy(`http://127.0.0.1:${port}/health`, harnessId === "openclaw" ? 240_000 : 180_000);
  if (!healthy) {
    const logs = await runTermuxSsh(`tail -n 40 "${dir}/agent.log" 2>/dev/null || true`, 15_000);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
    await addEvent(
      agentId,
      "error",
      `${harness.name} arrancó en Termux pero /health no respondió a tiempo. Últimos logs:\n${(logs.stdout || "").slice(-1200)}`
    );
    return;
  }
  await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 5 } });

  let pairingCode: string | null = null;
  if (harnessId === "openclaw") pairingCode = gatewayTokenFor(agent);

  let webUrl: string | null = null;
  await addEvent(agentId, "info", "Levantando túnel Cloudflare para la web UI del agente (URL temporal)…");
  try {
    await startTermuxTunnel(dir);
    webUrl = await waitTermuxTunnelUrl(dir, 150_000);
  } catch {
    webUrl = null;
  }
  if (!webUrl) {
    await addEvent(agentId, "warn", "No se pudo obtener la URL del túnel Cloudflare; el agente igual quedó online y podés reintentar restart.");
  }

  const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
  await prisma.agent.update({
    where: { id: agentId },
    data: { status: "running", deployStep: steps.length, webUrl, pairingCode },
  });
  if (webUrl) await addEvent(agentId, "info", `Web UI publicada por túnel Cloudflare temporal: ${webUrl}`);
  await addEvent(
    agentId,
    "success",
    `Agente "${agent.name}" online en Termux (${termuxHost()} · POCO X3 sin root) · ${harness.name} gateway healthy en 127.0.0.1:${port} · datos en ${dir}/data · canal ${CHANNELS[agent.channel as ChannelId]?.name ?? agent.channel}.`
  );
}

/**
 * Deploy real en el POCO X3 con Termux (sin root): instala el harness elegido, escribe su
 * config/env aislados en ./data, arranca el proceso en background con termux-wake-lock y
 * verifica salud/modelo. Soporta Hermes, ZeroClaw, PicoClaw y OpenClaw.
 */
export async function launchTermuxDeploy(agentId: string): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return;

  try {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "provisioning", deployStep: 0 } });
    const dir = termuxAgentDir(agent);
    const harness = HARNESSES[agent.harness as HarnessId];
    await addEvent(
      agentId,
      "info",
      process.env.TERMUX_LOCAL === "1"
        ? `Modo Termux (worker local): preparando ${dir}/ (Android sin root, sin Docker)`
        : `Modo Termux: conectando por SSH a ${termuxHost()} y preparando ${dir}/ (Android sin root, sin Docker)`
    );

    if (!harness || !["hermes", "zeroclaw", "picoclaw", "openclaw"].includes(agent.harness)) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `Harness ${agent.harness} no soportado en Termux.`);
      return;
    }

    const arch = await runTermuxSsh("uname -m; test -n \"$PREFIX\" && echo TERMUX", 20_000);
    if (!arch.ok || !/aarch64/.test(arch.stdout) || !/TERMUX/.test(arch.stdout)) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(
        agentId,
        "error",
        `No se pudo conectar a Termux (${termuxHost()}) o no es aarch64/Termux: ${(arch.error ?? arch.stdout ?? "").slice(-300)}`
      );
      return;
    }

    const mk = await runTermuxSsh(`mkdir -p "${dir}/data" "${dir}/tmp" && chmod 700 "${dir}"`, 20_000);
    if (!mk.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudo crear ${dir} por SSH en ${termuxHost()}: ${mk.error ?? "error"}`);
      return;
    }

    if (agent.harness === "hermes") {
      await launchHermesDeploy(agent, dir);
    } else {
      await launchNativeDeploy(agent, dir);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } }).catch(() => {});
    await addEvent(agentId, "error", `Deploy Termux falló inesperadamente: ${msg}`).catch(() => {});
  }
}

export async function termuxContainerAction(
  agent: Agent,
  action: "stop" | "start" | "restart"
): Promise<{ ok: boolean; error?: string }> {
  const dir = termuxAgentDir(agent);
  const isHermes = agent.harness === "hermes";
  if (action === "stop") {
    const res = await runTermuxSsh(`sh "${dir}/stop.sh" 2>&1 || true`, 60_000);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true };
  }

  const start = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; sh "${dir}/start.sh"`, 30_000);
  if (!start.ok) return { ok: false, error: start.error };
  if (isHermes) {
    const running = await waitGatewayRunning(dir, 60_000);
    if (!running) return { ok: false, error: "Hermes se inició en Termux pero el gateway no quedó vivo a tiempo" };
    return { ok: true };
  }
  const port =
    agent.harness === "zeroclaw"
      ? TERMUX_ZEROCLAW_PORT
      : agent.harness === "picoclaw"
        ? TERMUX_PICOCLAW_PORT
        : TERMUX_OPENCLAW_PORT;
  const healthy = await waitHttpHealthy(`http://127.0.0.1:${port}/health`, 240_000);
  if (!healthy) return { ok: false, error: `${agent.harness} se inició en Termux pero /health no respondió a tiempo` };
  // El túnel quick de Cloudflare genera URL nueva al recrearse: actualizamos Agent.webUrl.
  await startTermuxTunnel(dir);
  const webUrl = await waitTermuxTunnelUrl(dir, 150_000);
  if (webUrl) await prisma.agent.update({ where: { id: agent.id }, data: { webUrl } }).catch(() => {});
  return { ok: true };
}

export async function termuxDestroyAgent(agent: Agent): Promise<{ ok: boolean; error?: string }> {
  const dir = termuxAgentDir(agent);
  const res = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; rm -rf "${dir}"`, 60_000);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}
