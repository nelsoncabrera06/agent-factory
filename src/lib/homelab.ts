import "server-only";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { generateAgentConfig, gatewayTokenFor } from "./config-generator";
import { DEPLOY_STEPS, HARNESSES, HOMELAB_MOTO_REGION_ID, HOMELAB_TERMUX_REGION_ID, healthPortFor, type HarnessId } from "./catalog";
import { containerName } from "./local-docker";
import { launchMotoDeploy, motoContainerAction, motoDestroyAgent } from "./homelab-moto";
import { launchTermuxDeploy, termuxContainerAction, termuxDestroyAgent } from "./homelab-termux";

const execFileAsync = promisify(execFile);

/**
 * Entorno homelab: una laptop/PC Linux propia, accesible por SSH (alias de ~/.ssh/config).
 * No es esta Mac de desarrollo (eso es local-docker): acá se prueban agentes reales 24/7.
 *
 * Variables:
 *   HOMELAB_SSH_HOST   alias o IP (default: "linux")
 *   HOMELAB_SSH_USER   usuario SSH (opcional; si falta se usa el de ~/.ssh/config)
 *   HOMELAB_SSH_PORT   puerto (opcional)
 *   HOMELAB_SSH_KEY    ruta a clave privada (opcional)
 *   HOMELAB_DIR        directorio remoto base (default: /srv/agent-factory)
 */
export function isHomelabMode(): boolean {
  return process.env.DEPLOY_MODE === "homelab";
}

export function homelabSupportedHarness(harness: string, regionId: string = "homelab"): boolean {
  if (regionId === HOMELAB_MOTO_REGION_ID) return harness === "zeroclaw" || harness === "picoclaw";
  if (regionId === HOMELAB_TERMUX_REGION_ID) return harness === "hermes" || harness === "zeroclaw" || harness === "picoclaw" || harness === "openclaw";
  return harness === "picoclaw" || harness === "zeroclaw" || harness === "openclaw" || harness === "hermes";
}

export function homelabImageTag(harness: string): string {
  if (harness === "zeroclaw") return "0.9.1";
  if (harness === "openclaw") return "2026.12.14";
  if (harness === "hermes") return "1.0.6";
  return "0.3.1";
}

function sshTarget(): string {
  const host = process.env.HOMELAB_SSH_HOST || "linux";
  const user = process.env.HOMELAB_SSH_USER;
  return user ? `${user}@${host}` : host;
}

function sshArgs(remoteCmd: string): string[] {
  const args: string[] = [];
  const key = process.env.HOMELAB_SSH_KEY;
  if (key) args.push("-i", key);
  if (process.env.HOMELAB_SSH_PORT) args.push("-p", process.env.HOMELAB_SSH_PORT);
  args.push(
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "LogLevel=ERROR",
    sshTarget(),
    remoteCmd
  );
  return args;
}

export async function runSsh(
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

function remoteRoot(): string {
  return (process.env.HOMELAB_DIR || "/srv/agent-factory").replace(/\/+$/, "");
}

export function remoteAgentDir(agent: Pick<Agent, "id">): string {
  return `${remoteRoot()}/${agent.id}`;
}

function projectName(agent: Pick<Agent, "id">): string {
  return `af-${agent.id.slice(0, 8)}`;
}

function tunnelName(agent: Pick<Agent, "id">): string {
  return `af-tunnel-${agent.id.slice(0, 8)}`;
}

/** Web UI publicada solo en loopback del host homelab (el túnel la expone). */
function webPortInside(harness: string): number | null {
  if (harness === "zeroclaw") return 42617;
  if (harness === "openclaw") return 18789;
  return null;
}

async function addEvent(agentId: string, level: string, message: string) {
  await prisma.agentEvent.create({ data: { agentId, level, message } });
}

function base64(s: string): string {
  return Buffer.from(s, "utf8").toString("base64");
}

async function writeRemoteFile(dir: string, name: string, content: string, mode = "600"): Promise<void> {
  // base64 evita cualquier problema de comillas/escapes en el contenido generado.
  const target = `${dir}/${name}`;
  const res = await runSsh(
    `printf '%s' '${base64(content)}' | base64 -d > '${target}' && chmod ${mode} '${target}'`,
    30_000
  );
  if (!res.ok) throw new Error(`No se pudo escribir ${target} en el homelab: ${res.error ?? "error SSH"}`);
}

async function waitRemoteHealthy(agent: Agent, timeoutMs = 180_000): Promise<boolean> {
  const container = containerName(agent);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await runSsh(
      `docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' ${container} 2>/dev/null || true`,
      15_000
    );
    const out = (res.stdout || "").trim();
    if (out.includes("healthy") || /^running\s*$/.test(out)) return true;
    await new Promise((r) => setTimeout(r, 4000));
  }
  return false;
}

async function startTunnel(agent: Agent, port: number): Promise<string | null> {
  const name = tunnelName(agent);
  const ngrokToken = process.env.NGROK_TOKEN;
  const ngrokDomain = process.env.NGROK_DOMAIN;

  // Si hay cuenta ngrok configurada, URL fija e inmediata (recomendado para dev).
  if (ngrokToken && ngrokDomain) {
    const res = await runSsh(
      `docker rm -f ${name} >/dev/null 2>&1 || true; docker run -d --name ${name} --restart unless-stopped --network host -e NGROK_AUTHTOKEN=${JSON.stringify(ngrokToken)} ngrok/ngrok:latest http 127.0.0.1:${port} --url=${ngrokDomain} --log=stdout`,
      300_000
    );
    if (!res.ok) return null;
    const url = `https://${ngrokDomain}`;
    // Espera a que el contenedor siga vivo y responda el túnel.
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      const logs = await runSsh(`docker logs --tail 30 ${name} 2>&1 || true`, 15_000);
      const out = logs.stdout + "\n" + logs.stderr;
      if (/started tunnel|url=https:\/\//i.test(out)) return url;
      if (/ERR_NGROK|authentication failed|invalid/i.test(out)) return null;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return url;
  }

  const res = await runSsh(
    `docker rm -f ${name} >/dev/null 2>&1 || true; docker run -d --name ${name} --restart unless-stopped --network host cloudflare/cloudflared:latest tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:${port}`,
    180_000
  );
  if (!res.ok) return null;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const logs = await runSsh(`docker logs ${name} 2>&1 || true`, 15_000);
    const m = (logs.stdout + "\n" + logs.stderr).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m) return m[0];
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

async function prepareRemoteFiles(agent: Agent): Promise<{ dir: string; image: string }> {
  const dir = remoteAgentDir(agent);
  const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.picoclaw;
  const image = `${harness.image}:${agent.imageTag}`;
  const bundle = generateAgentConfig({ ...agent, opencodeEnabled: false });
  let compose = bundle.dockerCompose;

  const port = webPortInside(agent.harness);
  if (port) {
    // Publica el dashboard solo en 127.0.0.1 del host; nunca a internet directo.
    compose = compose.replace(
      /^( {4}container_name: .*)$/m,
      `$1\n    ports:\n      - "127.0.0.1:${port}:${port}"`
    );
  }

  const mk = await runSsh(`mkdir -p '${dir}/data' '${dir}/workspaces' && chmod 700 '${dir}'`, 20_000);
  if (!mk.ok) throw new Error(`No se pudo conectar por SSH al homelab (${sshTarget()}): ${mk.error ?? "error"}`);
  await writeRemoteFile(dir, ".env", bundle.envFile + "\n", "600");
  await writeRemoteFile(dir, "docker-compose.yml", compose, "644");
  return { dir, image };
}

/**
 * Deploy real en el homelab: copia .env + compose por SSH, levanta el contenedor con
 * volumen persistente ./data y (para harness con web UI) abre un túnel Cloudflare temporal.
 */
export async function launchHomelabDeploy(agentId: string): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return;
  if (agent.region === HOMELAB_MOTO_REGION_ID) return launchMotoDeploy(agentId);
  if (agent.region === HOMELAB_TERMUX_REGION_ID) return launchTermuxDeploy(agentId);

  try {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "provisioning", deployStep: 0 } });
    await addEvent(agentId, "info", `Modo homelab: conectando por SSH a ${sshTarget()} y preparando ${remoteAgentDir(agent)}/`);

    let prepared: { dir: string; image: string };
    try {
      prepared = await prepareRemoteFiles(agent);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudieron preparar los archivos en el homelab: ${msg}`);
      return;
    }
    const { dir, image } = prepared;
    await addEvent(agentId, "info", `Levantando contenedor real en el homelab (imagen ${image}, volumen ./data persistente)`);

    const up = await runSsh(
      `cd '${dir}' && docker compose -p ${projectName(agent)} up -d --remove-orphans`,
      10 * 60_000
    );
    if (!up.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `docker compose up falló en el homelab: ${up.error ?? "error desconocido"}`);
      return;
    }
    await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 3 } });

    const healthy = await waitRemoteHealthy(agent);
    if (!healthy) {
      const logs = await runSsh(`docker logs --tail 40 ${containerName(agent)} 2>&1 || true`, 15_000);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(
        agentId,
        "error",
        `El contenedor arrancó en el homelab pero no quedó healthy a tiempo. Últimos logs:\n${(logs.stdout || "").slice(-1000)}`
      );
      return;
    }
    await prisma.agent.update({ where: { id: agentId }, data: { deployStep: 5 } });

    let pairingCode: string | null = null;
    if (agent.harness === "zeroclaw") {
      const pairRes = await runSsh(`docker exec ${containerName(agent)} zeroclaw gateway get-paircode 2>&1 || true`, 15_000);
      const m = (pairRes.stdout + "\n" + pairRes.stderr).match(/X-Pairing-Code:\s*([A-Za-z0-9_-]+)/);
      pairingCode = m?.[1] ?? null;
    } else if (agent.harness === "openclaw") {
      // El token del gateway es también la credencial del Control UI (se muestra una vez en el panel).
      pairingCode = gatewayTokenFor(agent);
    }

    let webUrl: string | null = null;
    const port = webPortInside(agent.harness);
    if (port) {
      await addEvent(agentId, "info", "Levantando túnel Cloudflare para la web UI del agente (URL temporal)…");
      webUrl = await startTunnel(agent, port);
      if (!webUrl) {
        await addEvent(agentId, "warn", "No se pudo obtener la URL del túnel Cloudflare; el agente igual quedó online en el homelab.");
      }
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
      `Agente "${agent.name}" online en homelab (${sshTarget()}) · contenedor ${containerName(agent)} healthy · volumen ${dir}/data persistente · /webchat redirige a la URL actual.`
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } }).catch(() => {});
    await addEvent(agentId, "error", `Deploy homelab falló inesperadamente: ${msg}`).catch(() => {});
  }
}

export async function homelabContainerAction(
  agent: Agent,
  action: "stop" | "start" | "restart"
): Promise<{ ok: boolean; error?: string }> {
  if (agent.region === HOMELAB_MOTO_REGION_ID) return motoContainerAction(agent, action);
  if (agent.region === HOMELAB_TERMUX_REGION_ID) return termuxContainerAction(agent, action);
  const dir = remoteAgentDir(agent);
  const tunnel = tunnelName(agent);
  const base = `cd '${dir}' && docker compose -p ${projectName(agent)}`;
  let cmd: string;
  if (action === "stop") {
    cmd = `${base} stop; docker stop ${tunnel} >/dev/null 2>&1 || true`;
  } else if (action === "restart") {
    cmd = `${base} up -d --force-recreate; docker start ${tunnel} >/dev/null 2>&1 || true`;
  } else {
    cmd = `${base} up -d; docker start ${tunnel} >/dev/null 2>&1 || true`;
  }
  const res = await runSsh(cmd, 120_000);
  if (!res.ok) return { ok: false, error: res.error };
  if (action !== "stop") {
    const healthy = await waitRemoteHealthy(agent, 90_000);
    if (!healthy) return { ok: false, error: "El contenedor se inició en el homelab pero no quedó healthy a tiempo" };
  }
  return { ok: true };
}

export async function homelabDestroyAgent(agent: Agent): Promise<{ ok: boolean; error?: string }> {
  if (agent.region === HOMELAB_MOTO_REGION_ID) return motoDestroyAgent(agent);
  if (agent.region === HOMELAB_TERMUX_REGION_ID) return termuxDestroyAgent(agent);
  const dir = remoteAgentDir(agent);
  const tunnel = tunnelName(agent);
  const res = await runSsh(
    `docker rm -f ${tunnel} >/dev/null 2>&1 || true; ` +
      `if [ -d '${dir}' ]; then cd '${dir}' && docker compose -p ${projectName(agent)} down -v --remove-orphans; fi; ` +
      `docker rm -f ${containerName(agent)} >/dev/null 2>&1 || true; ` +
      `rm -rf '${dir}'`,
    120_000
  );
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true };
}
