import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { containerName } from "./local-docker";
import { runSsh } from "./homelab";
import { sshRun } from "./gcp-provisioner";
import { HOMELAB_TERMUX_REGION_ID, REGIONS } from "./catalog";
import { runTermuxSsh, termuxAgentDir } from "./homelab-termux";

const execFileAsync = promisify(execFile);

// Evita que el polling del panel acumule procesos CLI pesados de OpenClaw.
const pendingInFlight = new Map<string, Promise<{ ok: boolean; pending: PendingOpenClawDevice[]; detail?: string }>>();

export interface PendingOpenClawDevice {
  requestId: string;
  deviceId?: string;
  clientId?: string;
  platform?: string;
  remoteIp?: string;
  createdAtMs?: number;
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

async function runOpenClawCli(
  agent: Pick<Agent, "id" | "harness" | "publicIp" | "region">,
  args: string[],
  timeoutMs = 12_000
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  if (agent.harness !== "openclaw") return { ok: false, stdout: "", stderr: "", error: "El agente no es OpenClaw" };
  const container = containerName(agent);
  const quoted = args.map(shellQuote).join(" ");

  const regionProvider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
  if (regionProvider === "local") {
    const dockerBin = process.env.DOCKER_BIN || "docker";
    try {
      const { stdout, stderr } = await execFileAsync(dockerBin, ["exec", container, "node", "openclaw.mjs", ...args], {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { ok: true, stdout: String(stdout), stderr: String(stderr) };
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string; message?: string };
      return {
        ok: false,
        stdout: String(err.stdout ?? ""),
        stderr: String(err.stderr ?? ""),
        error: (err.stderr || err.stdout || err.message || "error ejecutando openclaw").toString().slice(-600),
      };
    }
  }

  if (agent.region === HOMELAB_TERMUX_REGION_ID) {
    const dir = termuxAgentDir(agent);
    const cmd = `set -eu
BASE="${dir}"
CACHE="$(CDPATH= cd -- "$BASE/.." && pwd)/_cache"
set -a
. "$BASE/af-env.sh" 2>/dev/null || true
set +a
export DATA_DIR="$BASE/data"
export HOME="$BASE/data"
export OPENCLAW_HOME="$DATA_DIR"
export OPENCLAW_STATE_DIR="$DATA_DIR/.openclaw"
export OPENCLAW_CONFIG_DIR="$DATA_DIR/.openclaw"
export OPENCLAW_CONFIG_PATH="$DATA_DIR/.openclaw/openclaw.json"
export OPENCLAW_WORKSPACE_DIR="$DATA_DIR/workspace"
export OPENCLAW_GATEWAY_PORT=18789
export TMPDIR="$BASE/tmp"
exec node "$CACHE/openclaw/node_modules/openclaw/openclaw.mjs" ${quoted}`;
    // BASE usa la ruta literal del dir (puede contener $HOME), por eso comillas dobles.
    return runTermuxSsh(cmd, timeoutMs);
  }

  if (regionProvider === "homelab") {
    return runSsh(`docker exec ${container} node openclaw.mjs ${quoted}`, timeoutMs);
  }

  if (regionProvider === "gcp" && agent.publicIp) {
    return sshRun(agent.publicIp, `sudo docker exec ${container} node openclaw.mjs ${quoted}`, timeoutMs);
  }

  return { ok: false, stdout: "", stderr: "", error: "Entorno de deploy no reconocido" };
}

/** Lista requests de aprobación de navegador pendientes en el Control UI de OpenClaw. */
export async function listPendingOpenClawDevices(
  agent: Pick<Agent, "id" | "harness" | "publicIp" | "region">
): Promise<{ ok: boolean; pending: PendingOpenClawDevice[]; detail?: string }> {
  if (agent.harness !== "openclaw") return { ok: true, pending: [] };
  const existing = pendingInFlight.get(agent.id);
  if (existing) return existing;
  const run = listPendingUncached(agent).finally(() => pendingInFlight.delete(agent.id));
  pendingInFlight.set(agent.id, run);
  return run;
}

async function listPendingUncached(
  agent: Pick<Agent, "id" | "harness" | "publicIp" | "region">
): Promise<{ ok: boolean; pending: PendingOpenClawDevice[]; detail?: string }> {
  const res = await runOpenClawCli(agent, ["devices", "list", "--json"]);
  if (!res.ok) return { ok: false, pending: [], detail: res.error };
  try {
    const jsonStart = res.stdout.indexOf("{");
    const parsed = JSON.parse(jsonStart >= 0 ? res.stdout.slice(jsonStart) : res.stdout) as {
      pending?: PendingOpenClawDevice[];
    };
    const pending = (parsed.pending ?? []).filter((p) => p && p.requestId).map((p) => ({
      requestId: p.requestId,
      deviceId: p.deviceId,
      clientId: p.clientId,
      platform: p.platform,
      remoteIp: p.remoteIp,
      createdAtMs: p.createdAtMs,
    }));
    return { ok: true, pending };
  } catch (e) {
    return { ok: false, pending: [], detail: e instanceof Error ? e.message : "No se pudo parsear devices list" };
  }
}

/** Aprueba una request puntual (por requestId). */
export async function approveOpenClawDevice(
  agent: Pick<Agent, "id" | "harness" | "publicIp" | "region">,
  requestId: string
): Promise<{ ok: boolean; detail?: string }> {
  if (agent.harness !== "openclaw") return { ok: false, detail: "El agente no es OpenClaw" };
  const res = await runOpenClawCli(agent, ["devices", "approve", requestId, "--json"]);
  return { ok: res.ok, detail: res.ok ? undefined : res.error };
}

/** Aprueba automáticamente la request pendiente más reciente (si existe). */
export async function approvePendingOpenClawDevices(
  agent: Pick<Agent, "id" | "harness" | "publicIp" | "region">
): Promise<{ ok: boolean; approved: boolean; detail?: string }> {
  if (agent.harness !== "openclaw") return { ok: true, approved: false };
  const res = await runOpenClawCli(agent, ["devices", "approve", "--latest", "--json"], 12_000);
  const out = `${res.stdout}\n${res.stderr}`;
  const nonePending = /no pending/i.test(out);
  if (!res.ok && nonePending) return { ok: true, approved: false, detail: out.slice(-400) };
  return { ok: res.ok, approved: res.ok && !nonePending, detail: res.ok ? undefined : res.error };
}
