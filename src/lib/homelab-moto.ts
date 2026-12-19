import "server-only";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { generateAgentConfig } from "./config-generator";
import { DEPLOY_STEPS, HARNESSES, type HarnessId } from "./catalog";
import { patchPicoclawEntrypoint } from "./homelab-termux";

const execFileAsync = promisify(execFile);

const ZEROCLAW_VERSION = "v0.9.1";
const ZEROCLAW_URL =
  "https://github.com/zeroclaw-labs/zeroclaw/releases/download/v0.9.1/zeroclaw-aarch64-unknown-linux-musl.tar.gz";
const ZEROCLAW_ARM64_SHA256 = "fa489ca807cd731157b66f736d5107e56544f3c01167689bb48163e3dfe82c8b";
const CLOUDFLARED_URL = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64";
const PICOCLAW_VERSION = "v0.3.1";
const PICOCLAW_URL =
  "https://github.com/sipeed/picoclaw/releases/download/v0.3.1/picoclaw_Linux_arm64.tar.gz";
const PICOCLAW_ARM64_SHA256 = "e78ab0de05d000698ff8b32458e71cb3134e52e9eaf540e3323a72e9914de060";
const MOTO_GATEWAY_PORT = 42617;
const MOTO_PICOCLAW_PORT = 18790;
const MOTO_PICOCLAW_WEB_PORT = 18800;

/**
 * Nodo "Moto G3" del homelab: Motorola Moto G3 con postmarketOS/Linux nativo (aarch64, 1 GB RAM).
 * No hay Docker: ZeroClaw corre como binario estático musl + config.toml generado por el mismo
 * entrypoint que la imagen Docker, datos persistentes en ./data y túnel Cloudflare para la web UI.
 *
 * Variables:
 *   MOTO_SSH_HOST   alias/IP de ~/.ssh/config (default: "moto" = nelson@192.168.0.109 con key pmos_moto)
 *   MOTO_SSH_KEY    ruta a clave privada (opcional si ya está en ~/.ssh/config)
 *   MOTO_SSH_PORT   puerto SSH (opcional)
 *   MOTO_DIR        directorio remoto base (default: /home/nelson/agent-factory)
 */
function motoHost(): string {
  return process.env.MOTO_SSH_HOST || "moto";
}

function motoRoot(): string {
  return (process.env.MOTO_DIR || "/home/nelson/agent-factory").replace(/\/+$/, "");
}

export function motoAgentDir(agent: Pick<Agent, "id">): string {
  return `${motoRoot()}/${agent.id}`;
}

function sshArgs(remoteCmd: string): string[] {
  const args: string[] = [];
  const key = process.env.MOTO_SSH_KEY;
  if (key) args.push("-i", key);
  if (process.env.MOTO_SSH_PORT) args.push("-p", process.env.MOTO_SSH_PORT);
  args.push(
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "LogLevel=ERROR",
    motoHost(),
    remoteCmd
  );
  return args;
}

async function runMotoSsh(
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
  const res = await runMotoSsh(
    `printf '%s' '${base64(content)}' | base64 -d > '${target}' && chmod ${mode} '${target}'`,
    30_000
  );
  if (!res.ok) throw new Error(`No se pudo escribir ${target} en el Moto G3: ${res.error ?? "error SSH"}`);
}

function buildScripts(root: string, harness: "zeroclaw" | "picoclaw"): Record<string, { content: string; mode: string }> {
  const cache = `${root}/_cache`;
  const tunnelPort = harness === "picoclaw" ? MOTO_PICOCLAW_WEB_PORT : MOTO_GATEWAY_PORT;
  const commonStop = `#!/bin/sh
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
`;
  const tunnel = {
    mode: "755",
    content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE=${shellQuote(cache)}
if [ -f "$BASE/tunnel.pid" ] && kill -0 "$(cat "$BASE/tunnel.pid")" 2>/dev/null; then
  exit 0
fi
rm -f "$BASE/tunnel.pid" "$BASE/tunnel.log"
nohup "$CACHE/cloudflared" tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:${tunnelPort} > "$BASE/tunnel.log" 2>&1 < /dev/null &
echo $! > "$BASE/tunnel.pid"
`,
  };
  const stop = { mode: "755", content: commonStop };

  if (harness === "zeroclaw") {
    return {
      "af-env.sh": { content: "", mode: "600" },
      "run.sh": {
        mode: "755",
        content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE=${shellQuote(cache)}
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
mkdir -p "$ZEROCLAW_CONFIG_DIR" "$ZEROCLAW_DATA_DIR" "$DATA_DIR/workspace" "$TMPDIR"
if [ "\${1:-}" = "daemon" ]; then
  shift
  exec sh "$BASE/entrypoint.sh" daemon "$@"
fi
exec "$CACHE/zeroclaw/zeroclaw" "$@"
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
nohup sh "$BASE/run.sh" daemon > "$BASE/agent.log" 2>&1 < /dev/null &
echo $! > "$BASE/agent.pid"
`,
      },
      "stop.sh": stop,
      "tunnel.sh": tunnel,
    };
  }

  return {
    "af-env.sh": { content: "", mode: "600" },
    "run.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE=${shellQuote(cache)}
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
exec sh "$BASE/entrypoint.sh" gateway "$@"
`,
    },
    "start.sh": {
      mode: "755",
      content: `#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
CACHE=${shellQuote(cache)}
if [ ! -f "$BASE/agent.pid" ] || ! kill -0 "$(cat "$BASE/agent.pid")" 2>/dev/null; then
  rm -f "$BASE/agent.pid"
  nohup sh "$BASE/run.sh" > "$BASE/agent.log" 2>&1 < /dev/null &
  echo $! > "$BASE/agent.pid"
fi
if [ ! -f "$BASE/launcher.pid" ] || ! kill -0 "$(cat "$BASE/launcher.pid")" 2>/dev/null; then
  rm -f "$BASE/launcher.pid"
  mkdir -p "$BASE/data"
  nohup env HOME="$BASE/data" PICOCLAW_HOME="$BASE/data" PICOCLAW_CONFIG="$BASE/data/config.json" PATH="$CACHE/picoclaw:$PATH" "$CACHE/picoclaw/picoclaw-launcher" -console -no-browser -host 127.0.0.1 -port ${MOTO_PICOCLAW_WEB_PORT} "$BASE/data/config.json" > "$BASE/launcher.log" 2>&1 < /dev/null &
  echo $! > "$BASE/launcher.pid"
fi
`,
    },
    "stop.sh": stop,
    "tunnel.sh": tunnel,
  };
}

async function ensureBinaries(harness: "zeroclaw" | "picoclaw"): Promise<void> {
  const cache = `${motoRoot()}/_cache`;
  const zcBlock =
    harness === "zeroclaw"
      ? `ZC=${shellQuote(cache)}/zeroclaw
if [ ! -x "$ZC/zeroclaw" ] || [ ! -d "$ZC/web/dist" ]; then
  cd ${shellQuote(cache)}
  rm -rf zeroclaw.tmp zeroclaw.tar.gz
  wget -q -T 60 -O zeroclaw.tar.gz ${shellQuote(ZEROCLAW_URL)}
  echo "${ZEROCLAW_ARM64_SHA256}  zeroclaw.tar.gz" | sha256sum -c -
  mkdir -p zeroclaw.tmp
  tar -xzf zeroclaw.tar.gz -C zeroclaw.tmp
  rm -f zeroclaw.tar.gz
  rm -rf zeroclaw
  mv zeroclaw.tmp zeroclaw
  echo "zeroclaw ${ZEROCLAW_VERSION} instalado"
fi
`
      : `PC=${shellQuote(cache)}/picoclaw
if [ ! -x "$PC/picoclaw" ] || [ ! -x "$PC/picoclaw-launcher" ]; then
  cd ${shellQuote(cache)}
  rm -rf picoclaw.tmp picoclaw.tar.gz
  wget -q -T 60 -O picoclaw.tar.gz ${shellQuote(PICOCLAW_URL)}
  echo "${PICOCLAW_ARM64_SHA256}  picoclaw.tar.gz" | sha256sum -c -
  mkdir -p picoclaw.tmp
  tar -xzf picoclaw.tar.gz -C picoclaw.tmp
  rm -f picoclaw.tar.gz
  rm -rf picoclaw
  mv picoclaw.tmp picoclaw
  echo "picoclaw ${PICOCLAW_VERSION} instalado"
fi
`;
  const cmd = `set -e
mkdir -p ${shellQuote(cache)}
${zcBlock}CF=${shellQuote(cache)}/cloudflared
if [ ! -x "$CF" ]; then
  wget -q -T 60 -O "$CF.tmp" ${shellQuote(CLOUDFLARED_URL)}
  chmod +x "$CF.tmp"
  mv "$CF.tmp" "$CF"
  echo "cloudflared instalado"
fi
`;
  const res = await runMotoSsh(cmd, 10 * 60_000);
  if (!res.ok) {
    throw new Error(`No se pudieron instalar los binarios en el Moto G3: ${(res.error ?? "").slice(-800)}`);
  }
}

async function waitMotoHealthy(port: number, timeoutMs = 180_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runMotoSsh(
      `wget -q -O - http://127.0.0.1:${port}/health 2>/dev/null | head -c 200`,
      15_000
    );
    if (res.ok) return true;
    await new Promise((r) => setTimeout(r, 2500));
  }
  return false;
}

async function waitMotoTunnelUrl(dir: string, timeoutMs = 90_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runMotoSsh(`cat '${dir}/tunnel.log' 2>/dev/null || true`, 15_000);
    const m = (res.stdout + "\n" + res.stderr).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m) return m[0];
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

async function readPairingCode(dir: string): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const res = await runMotoSsh(`sh '${dir}/run.sh' gateway get-paircode 2>&1 || true`, 20_000);
    const m = (res.stdout + "\n" + res.stderr).match(/X-Pairing-Code:\s*([A-Za-z0-9_-]+)/);
    if (m?.[1]) return m[1];
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

/**
 * Deploy real nativo en el Moto G3: copia scripts + .env + config por SSH, instala binarios
 * estáticos en _cache/, arranca ZeroClaw como proceso en segundo plano y abre el túnel
 * Cloudflare para la web UI. Los datos quedan en ./data (persistente y migrable a VPS).
 */
export async function launchMotoDeploy(agentId: string): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return;

  try {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "provisioning", deployStep: 0 } });
    const dir = motoAgentDir(agent);
    await addEvent(agentId, "info", `Modo Moto G3: conectando por SSH a ${motoHost()} y preparando ${dir}/ (Linux nativo, sin Docker)`);

    const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.zeroclaw;
    if (agent.harness !== "zeroclaw" && agent.harness !== "picoclaw") {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", "El Moto G3 (postmarketOS, 1 GB RAM) solo soporta ZeroClaw y PicoClaw; OpenClaw/Hermes no entran en 1 GB.");
      return;
    }
    const motoHarness = agent.harness as "zeroclaw" | "picoclaw";
    const healthPort = motoHarness === "picoclaw" ? MOTO_PICOCLAW_PORT : MOTO_GATEWAY_PORT;

    const bundle = generateAgentConfig({ ...agent, opencodeEnabled: false });
    const entrypointRaw = await readFile(path.resolve(process.cwd(), `infra/docker/${motoHarness}/entrypoint.sh`), "utf8");
    const entrypoint = motoHarness === "picoclaw" ? patchPicoclawEntrypoint(entrypointRaw, agent) : entrypointRaw;
    const scripts = buildScripts(motoRoot(), motoHarness);

    const mk = await runMotoSsh(`mkdir -p '${dir}/data' '${dir}/tmp' && chmod 700 '${dir}'`, 20_000);
    if (!mk.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudo conectar por SSH al Moto G3 (${motoHost()}): ${mk.error ?? "error"}`);
      return;
    }

    await writeRemoteFile(dir, ".env", bundle.envFile + "\n", "600");
    await writeRemoteFile(dir, "af-env.sh", toShellEnv(bundle.envFile), "600");
    await writeRemoteFile(dir, "entrypoint.sh", entrypoint, "755");
    for (const [name, def] of Object.entries(scripts)) {
      if (name === "af-env.sh") continue;
      await writeRemoteFile(dir, name, def.content, def.mode);
    }
    await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 2 } });

    await addEvent(
      agentId,
      "info",
      `Instalando/verificando binarios estáticos (${motoHarness === "picoclaw" ? `PicoClaw ${PICOCLAW_VERSION}` : `ZeroClaw ${ZEROCLAW_VERSION}`} aarch64 + cloudflared) en ${motoRoot()}/_cache…`
    );
    try {
      await ensureBinaries(motoHarness);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", msg);
      return;
    }
    await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 3 } });

    await addEvent(agentId, "info", `Arrancando ${harness.name} nativo en el Moto G3 con datos en ${dir}/data …`);
    // Si ya había un proceso (re-deploy por cambio de config), lo detenemos antes de arrancar.
    const start = await runMotoSsh(`sh '${dir}/stop.sh' >/dev/null 2>&1 || true; sh '${dir}/start.sh'`, 30_000);
    if (!start.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudo iniciar ${harness.name} en el Moto G3: ${start.error ?? "error desconocido"}`);
      return;
    }

    const healthy = await waitMotoHealthy(healthPort, 180_000);
    if (!healthy) {
      const logs = await runMotoSsh(`tail -n 40 '${dir}/agent.log' 2>/dev/null || true`, 15_000);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(
        agentId,
        "error",
        `${harness.name} arrancó en el Moto G3 pero el gateway :${healthPort}/health no respondió a tiempo. Últimos logs:\n${(logs.stdout || "").slice(-1000)}`
      );
      return;
    }
    await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 5 } });
    await addEvent(agentId, "info", `Gateway ${harness.name} healthy en 127.0.0.1:${healthPort} (postmarketOS aarch64)`);

    const pairingCode = motoHarness === "zeroclaw" ? await readPairingCode(dir) : null;

    let webUrl: string | null = null;
    await addEvent(agentId, "info", "Levantando túnel Cloudflare para la web UI del agente (URL temporal)…");
    const tun = await runMotoSsh(`sh '${dir}/tunnel.sh'`, 30_000);
    if (tun.ok) {
      webUrl = await waitMotoTunnelUrl(dir, 90_000);
    }
    if (!webUrl) {
      await addEvent(agentId, "warn", "No se pudo obtener la URL del túnel Cloudflare; el agente igual quedó online en el Moto G3.");
    }

    const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
    await prisma.agent.update({
      where: { id: agentId },
      data: { status: "running", deployStep: steps.length, webUrl, pairingCode },
    });
    if (webUrl) {
      await addEvent(agentId, "info", `Web UI publicada por túnel Cloudflare temporal: ${webUrl}`);
    }
    await addEvent(
      agentId,
      "success",
      `Agente "${agent.name}" online en Moto G3 (${motoHost()} · postmarketOS nativo sin Docker) · ${harness.name} healthy · datos en ${dir}/data persistentes · /webchat redirige a la URL actual.`
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } }).catch(() => {});
    await addEvent(agentId, "error", `Deploy Moto G3 falló inesperadamente: ${msg}`).catch(() => {});
  }
}

export async function motoContainerAction(
  agent: Agent,
  action: "stop" | "start" | "restart"
): Promise<{ ok: boolean; error?: string }> {
  const dir = motoAgentDir(agent);
  if (action === "stop") {
    const res = await runMotoSsh(`sh '${dir}/stop.sh' 2>&1 || true`, 60_000);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true };
  }

  const start = await runMotoSsh(
    `sh '${dir}/stop.sh' >/dev/null 2>&1 || true; sh '${dir}/start.sh'`,
    30_000
  );
  if (!start.ok) return { ok: false, error: start.error };
  const healthPort = agent.harness === "picoclaw" ? MOTO_PICOCLAW_PORT : MOTO_GATEWAY_PORT;
  const healthy = await waitMotoHealthy(healthPort, 120_000);
  if (!healthy) return { ok: false, error: `${agent.harness} se inició en el Moto G3 pero el gateway no quedó healthy a tiempo` };

  // El túnel quick de Cloudflare saca URL nueva al recrearse: actualizamos Agent.webUrl.
  const tun = await runMotoSsh(`sh '${dir}/tunnel.sh'`, 30_000);
  if (tun.ok) {
    const webUrl = await waitMotoTunnelUrl(dir, 75_000);
    if (webUrl) await prisma.agent.update({ where: { id: agent.id }, data: { webUrl } }).catch(() => {});
  }
  return { ok: true };
}

export async function motoDestroyAgent(agent: Agent): Promise<{ ok: boolean; error?: string }> {
  const dir = motoAgentDir(agent);
  const res = await runMotoSsh(`sh '${dir}/stop.sh' >/dev/null 2>&1 || true; rm -rf '${dir}'`, 60_000);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}
