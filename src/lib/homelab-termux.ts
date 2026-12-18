import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { decryptSecret } from "./crypto";
import { CHANNELS, DEPLOY_STEPS, HARNESSES, PROVIDERS, type ChannelId, type HarnessId } from "./catalog";

const execFileAsync = promisify(execFile);

const TERMUX_HERMES_FINGERPRINT = "C572 B5FD D1A2 9CCF A9A9 12B6 840B 0848 E139 156D";

/**
 * Nodo "Termux" del homelab: Xiaomi POCO X3 NFC (aarch64, 6 GB RAM) con Android + Termux sin root.
 * No hay Docker: Hermes Agent se instala con el repo APT oficial de Nous Research para Termux
 * (paquete hermes-agent aarch64), config aislada por agente en HERMES_HOME=./data y gateway
 * corriendo con nohup + termux-wake-lock. Sin Chromium/Playwright (no soportado).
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

async function runTermuxSsh(
  remoteCmd: string,
  timeoutMs = 60_000
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("/usr/bin/ssh", sshArgs(remoteCmd), {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, stdout: String(stdout), stderr: String(stderr) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: string | number };
    const detail =
      [err.stderr, err.stdout].filter(Boolean).join("\n").trim() ||
      (err.code === "ENOENT" ? "No se encontró el binario ssh" : err.message) ||
      "Error ejecutando ssh";
    return { ok: false, stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? ""), error: detail.slice(-1500) };
  }
}

function base64(s: string): string {
  return Buffer.from(s, "utf8").toString("base64");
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
      const def = PROVIDERS[providerId as keyof typeof PROVIDERS];
      const baseUrl = (def as { baseUrl?: string } | undefined)?.baseUrl;
      if (apiKey && def) return { configProvider: "custom", baseUrl, envKey: "OPENAI_API_KEY" };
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

function buildScripts(dir: string): Record<string, { content: string; mode: string }> {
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
# También mata gateways huérfanos de este HERMES_HOME (p. ej. auto-arrancados por hermes chat)
if command -v pkill >/dev/null 2>&1; then
  pkill -f "HERMES_HOME=$BASE/data" 2>/dev/null || true
fi
`,
    },
  };
}

/** Instala/verifica Hermes Agent desde el repo APT oficial para Termux (aarch64). */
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

/**
 * Deploy real en el POCO X3 con Termux (sin root): instala Hermes vía APT oficial, escribe
 * config.yaml + .env aislados por agente en HERMES_HOME=./data, arranca el gateway en background
 * y verifica con una respuesta real del modelo.
 */
export async function launchTermuxDeploy(agentId: string): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return;

  try {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "provisioning", deployStep: 0 } });
    const dir = termuxAgentDir(agent);
    await addEvent(agentId, "info", `Modo Termux: conectando por SSH a ${termuxHost()} y preparando ${dir}/ (Android sin root, sin Docker)`);

    const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.hermes;
    if (agent.harness !== "hermes") {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", "El nodo Termux (POCO X3, sin root) solo soporta Hermes por ahora.");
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

    const mk = await runTermuxSsh(`mkdir -p "${dir}/data" && chmod 700 "${dir}"`, 20_000);
    if (!mk.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudo crear ${dir} por SSH en ${termuxHost()}: ${mk.error ?? "error"}`);
      return;
    }

    const { configYaml, envFile } = buildHermesConfig(agent);
    await writeRemoteFile(dir, ".env", envFile, "600");
    await writeRemoteFile(`${dir}/data`, "config.yaml", configYaml, "600");
    await writeRemoteFile(`${dir}/data`, ".env", envFile, "600");
    for (const [name, def] of Object.entries(buildScripts(dir))) {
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
  if (action === "stop") {
    const res = await runTermuxSsh(`sh "${dir}/stop.sh" 2>&1 || true`, 60_000);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true };
  }

  const start = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; sh "${dir}/start.sh"`, 30_000);
  if (!start.ok) return { ok: false, error: start.error };
  const running = await waitGatewayRunning(dir, 60_000);
  if (!running) return { ok: false, error: "Hermes se inició en Termux pero el gateway no quedó vivo a tiempo" };
  return { ok: true };
}

export async function termuxDestroyAgent(agent: Agent): Promise<{ ok: boolean; error?: string }> {
  const dir = termuxAgentDir(agent);
  const res = await runTermuxSsh(`sh "${dir}/stop.sh" >/dev/null 2>&1 || true; rm -rf "${dir}"`, 60_000);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}
