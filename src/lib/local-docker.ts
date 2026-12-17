import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { generateAgentConfig } from "./config-generator";
import { healthPortFor } from "./catalog";

const execFileAsync = promisify(execFile);

export function isLocalDockerMode(): boolean {
  return process.env.DEPLOY_MODE === "local-docker";
}

/**
 * Imágenes disponibles en el daemon local de Docker.
 * En modo local-docker sólo construimos PicoClaw por ahora; el resto de harnesses
 * sigue usando el deploy simulado.
 */
export function localImageFor(harness: string): string | null {
  switch (harness) {
    case "picoclaw":
      return process.env.LOCAL_IMAGE_PICOCLAW || "agent-picoclaw:0.3.1";
    case "zeroclaw":
      return process.env.LOCAL_IMAGE_ZEROCLAW || "agent-zeroclaw:0.9.1";
    case "openclaw":
      return process.env.LOCAL_IMAGE_OPENCLAW || "agent-openclaw:2026.12.14";
    default:
      return null;
  }
}

export function isLocalSupported(harness: string): boolean {
  return isLocalDockerMode() && localImageFor(harness) !== null;
}

/** Imagen concreta a levantar según el agente (gateway o launcher con webchat). */
export function localImageForAgent(agent: Pick<Agent, "harness" | "webLauncher">): string | null {
  if (!localImageFor(agent.harness)) return null;
  if (agent.harness === "picoclaw" && agent.webLauncher) {
    return process.env.LOCAL_IMAGE_PICOCLAW_LAUNCHER || "agent-picoclaw-launcher:0.3.1";
  }
  return localImageFor(agent.harness);
}

/** Pide al SO un puerto libre en 127.0.0.1 para publicar el webchat local. */
export function allocateLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error("No se pudo asignar un puerto local"))));
    });
  });
}

function deployRoot(): string {
  return process.env.LOCAL_DEPLOY_DIR || path.join(process.cwd(), ".af-deploy");
}

export function agentDeployDir(agent: Pick<Agent, "id">): string {
  return path.join(deployRoot(), agent.id);
}

function projectName(agent: Pick<Agent, "id">): string {
  return `af-${agent.id.slice(0, 8)}`;
}

export function containerName(agent: Pick<Agent, "harness" | "id">): string {
  return `af-${agent.harness}-${agent.id.slice(0, 8)}`;
}

function resolveDockerBin(): string {
  const envBin = process.env.DOCKER_BIN;
  if (envBin) return envBin;
  const home = process.env.HOME || "";
  const candidates = [
    "/usr/local/bin/docker",
    "/opt/homebrew/bin/docker",
    home ? path.join(home, ".docker/bin/docker") : "",
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return "docker";
}

async function runDocker(
  args: string[],
  opts: { cwd?: string; timeoutMs?: number } = {}
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(resolveDockerBin(), args, {
      cwd: opts.cwd,
      timeout: opts.timeoutMs ?? 90_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env },
    });
    return { ok: true, stdout: String(stdout), stderr: String(stderr) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: string | number };
    const detail = [err.stderr, err.stdout].filter(Boolean).join("\n").trim() || err.message || "Error ejecutando docker";
    return {
      ok: false,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? ""),
      error: err.code === "ENOENT" ? "No se encontró el binario docker. ¿Está abierto Docker Desktop?" : detail.slice(-1200),
    };
  }
}

async function writeLocalDeployFiles(agent: Agent): Promise<{ ok: true; dir: string; composeFile: string } | { ok: false; error: string }> {
  const image = localImageForAgent(agent);
  if (!image) return { ok: false, error: `No hay imagen local para ${agent.harness}` };

  const dir = agentDeployDir(agent);
  await mkdir(dir, { recursive: true });

  // En local no existe todavía el worker OpenCode: desactivamos ese servicio para no
  // intentar bajar ghcr.io/nelsoncabrera06/agent-opencode.
  const bundle = generateAgentConfig({ ...agent, opencodeEnabled: false });
  // El compose ya sale con el puerto y healthcheck correctos para cada harness.
  let compose = bundle.dockerCompose.replace(/^ {4}image: .*$/m, `    image: ${image}`);
  if (agent.webLauncher && agent.webPort) {
    // Publica la interfaz web solo en localhost del host; nunca 0.0.0.0.
    // PicoClaw launcher escucha en 18800; ZeroClaw 42617; OpenClaw Control UI 18789.
    const insidePort = agent.harness === "zeroclaw" || agent.harness === "openclaw" ? healthPortFor(agent.harness) : 18800;
    compose = compose.replace(
      /^( {4}container_name: .*)$/m,
      `$1\n    ports:\n      - "127.0.0.1:${agent.webPort}:${insidePort}"`
    );
  }

  const composeFile = path.join(dir, "docker-compose.yml");
  const envFile = path.join(dir, ".env");
  await writeFile(envFile, bundle.envFile + "\n", { mode: 0o600 });
  await chmod(envFile, 0o600).catch(() => {});
  await writeFile(composeFile, compose);
  return { ok: true, dir, composeFile };
}

function composeBase(agent: Agent): string[] {
  return ["compose", "-p", projectName(agent), "-f", path.join(agentDeployDir(agent), "docker-compose.yml")];
}

async function waitHealthy(container: string, healthPort = 18790, timeoutMs = 20_000): Promise<boolean> {
  void healthPort;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runDocker(
      ["inspect", "-f", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}", container],
      { timeoutMs: 5_000 }
    );
    const out = (res.stdout || "").trim();
    if (res.ok && (out.includes("healthy") || /^running\s*$/.test(out))) return true;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

export interface LocalDeployResult {
  ok: boolean;
  error?: string;
  logs?: string;
}

/** Crea/recrea el contenedor local con la config actual del agente y espera /health. */
export async function deployLocalAgent(agent: Agent, opts: { recreate?: boolean } = {}): Promise<LocalDeployResult> {
  const files = await writeLocalDeployFiles(agent);
  if (!files.ok) return { ok: false, error: files.error };

  const args = [...composeBase(agent), "up", "-d", "--remove-orphans"];
  if (opts.recreate) args.push("--force-recreate");
  const up = await runDocker(args, { cwd: files.dir, timeoutMs: 120_000 });
  if (!up.ok) return { ok: false, error: up.error, logs: [up.stdout, up.stderr].filter(Boolean).join("\n") };

  const healthy = await waitHealthy(containerName(agent), healthPortFor(agent.harness));
  if (!healthy) {
    const logs = await runDocker(["logs", "--tail", "40", containerName(agent)], { timeoutMs: 10_000 });
    return {
      ok: false,
      error: "El contenedor arrancó pero /health no respondió a tiempo",
      logs: [logs.stdout, logs.stderr].filter(Boolean).join("\n").slice(-1200),
    };
  }
  return { ok: true, logs: up.stderr };
}

export async function stopLocalAgent(agent: Agent): Promise<LocalDeployResult> {
  const dir = agentDeployDir(agent);
  if (!existsSync(dir)) return { ok: false, error: "No existe el deploy local de este agente" };
  const res = await runDocker([...composeBase(agent), "stop"], { cwd: dir, timeoutMs: 60_000 });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function removeLocalAgent(agent: Agent): Promise<LocalDeployResult> {
  const dir = agentDeployDir(agent);
  if (existsSync(dir)) {
    const res = await runDocker([...composeBase(agent), "down", "-v", "--remove-orphans"], {
      cwd: dir,
      timeoutMs: 60_000,
    });
    if (!res.ok) return { ok: false, error: res.error };
  }
  await runDocker(["rm", "-f", containerName(agent)], { timeoutMs: 30_000 });
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  return { ok: true };
}

/** Lee el pairing code vigente del gateway de ZeroClaw (para login del dashboard). */
export async function getZeroClawPairingCode(agent: Pick<Agent, "id" | "harness">): Promise<string | null> {
  if (agent.harness !== "zeroclaw") return null;
  const res = await runDocker(["exec", containerName(agent), "zeroclaw", "gateway", "get-paircode"], {
    timeoutMs: 10_000,
  });
  if (!res.ok) return null;
  const match = (res.stdout + "\n" + res.stderr).match(/X-Pairing-Code:\s*([A-Za-z0-9_-]+)/);
  return match?.[1] ?? null;
}

export function localDeployExists(agent: Pick<Agent, "id">): boolean {
  return existsSync(path.join(agentDeployDir(agent), "docker-compose.yml"));
}
