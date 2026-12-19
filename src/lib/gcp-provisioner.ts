import "server-only";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { generateAgentConfig, gatewayTokenFor } from "./config-generator";
import { DEPLOY_STEPS, GCP_DEFAULT_REGION_ID, GCP_REGION_MAP, HARNESSES, healthPortFor, type HarnessId } from "./catalog";
import { containerName } from "./local-docker";

const execFileAsync = promisify(execFile);

export function isGcpMode(): boolean {
  return process.env.DEPLOY_MODE === "gcp";
}

export function gcpSupportedHarness(harness: string): boolean {
  return harness === "picoclaw" || harness === "zeroclaw" || harness === "openclaw" || harness === "hermes";
}

/** Tamaño de VM GCP según harness. Solo e2-micro es Always Free; OpenClaw/Hermes son pagas. */
export function gcpMachineType(harness: string): string {
  if (harness === "hermes") return "e2-standard-2"; // 2 vCPU · 8 GB RAM
  if (harness === "openclaw") return "e2-medium"; // 2 vCPU · 4 GB RAM
  return "e2-micro"; // 1 GB compartida · Always Free (Pico/ZeroClaw)
}

function terraformBin(): string {
  if (process.env.TERRAFORM_BIN) return process.env.TERRAFORM_BIN;
  for (const c of ["/opt/homebrew/bin/terraform", "/usr/local/bin/terraform"]) {
    if (existsSync(c)) return c;
  }
  return "terraform";
}

function gcpWorkRoot(): string {
  return process.env.AF_GCP_DIR || path.join(process.cwd(), ".af-gcp");
}

function gcpModuleDir(): string {
  return path.join(process.cwd(), "infra", "terraform", "gcp");
}

function workDir(agentId: string): string {
  return path.join(gcpWorkRoot(), agentId);
}

function healthPort(harness: string): number {
  return healthPortFor(harness);
}

function webPortFor(harness: string): number | null {
  if (harness === "zeroclaw") return 42617;
  if (harness === "openclaw") return 18789;
  return null;
}

function sshPrivateKeyPath(): string {
  return process.env.GCP_SSH_PRIVATE_KEY_PATH || path.join(os.homedir(), ".ssh", "id_ed25519");
}

async function runCmd(
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd: opts.cwd,
      timeout: opts.timeoutMs ?? 120_000,
      maxBuffer: 10 * 1024 * 1024,
      env: opts.env ?? process.env,
    });
    return { ok: true, stdout: String(stdout), stderr: String(stderr) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: string | number };
    const detail = [err.stderr, err.stdout].filter(Boolean).join("\n").trim() || err.message || "error ejecutando comando";
    return {
      ok: false,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? ""),
      error: err.code === "ENOENT" ? `No se encontró el binario ${bin}` : detail.slice(-1500),
    };
  }
}

export async function sshRun(ip: string, cmd: string, timeoutMs = 15_000) {
  const key = sshPrivateKeyPath();
  const user = process.env.GCP_SSH_USER || "ubuntu";
  const args = [
    "-i",
    key,
    "-o",
    "StrictHostKeyChecking=no",
    "-o",
    "UserKnownHostsFile=/dev/null",
    "-o",
    "ConnectTimeout=5",
    "-o",
    "BatchMode=yes",
    "-o",
    "LogLevel=ERROR",
    `${user}@${ip}`,
    cmd,
  ];
  return runCmd(path.join("/usr/bin", "ssh"), args, { timeoutMs });
}

async function addEvent(agentId: string, level: string, message: string) {
  await prisma.agentEvent.create({ data: { agentId, level, message } });
}

function tfString(content: string): string {
  // JSON string válido como string HCL (con \n, \" y \\).
  return JSON.stringify(content.replace(/\n$/, ""));
}

function buildTfvars(agent: Agent, region: string, zone: string, image: string, envFile: string, compose: string): string {
  const projectId = process.env.GCP_PROJECT_ID || "agent-factory-nc-2026";
  const pub = process.env.GCP_SSH_PUBLIC_KEY || "";
  const pubPath = process.env.GCP_SSH_PUBLIC_KEY_PATH || path.join(os.homedir(), ".ssh", "id_ed25519.pub");
  if (!pub && !existsSync(pubPath)) {
    throw new Error(`No se encontró la clave pública SSH (${pubPath}). Definí GCP_SSH_PUBLIC_KEY o generá una.`);
  }
  const sshPublicKey = (pub || readFileSync(pubPath, "utf8")).trim();
  const sshUser = process.env.GCP_SSH_USER || "ubuntu";
  const cidr = process.env.GCP_SSH_SOURCE_CIDR || "0.0.0.0/0";
  const projectJson = JSON.stringify(projectId);
  const imageJson = JSON.stringify(image);
  const pubJson = JSON.stringify(sshPublicKey);
  const userJson = JSON.stringify(sshUser);
  const cidrJson = JSON.stringify(cidr);
  const machineType = gcpMachineType(agent.harness);
  return `project_id = ${projectJson}
region = ${JSON.stringify(region)}
zone = ${JSON.stringify(zone)}
agent_id = ${JSON.stringify(agent.id)}
harness = ${JSON.stringify(agent.harness)}
image = ${imageJson}
machine_type = ${JSON.stringify(machineType)}
disk_size_gb = 30
ssh_user = ${userJson}
ssh_public_key = ${pubJson}
ssh_source_cidr = ${cidrJson}

env_file_content = ${tfString(envFile)}

compose_file_content = ${tfString(compose)}
`;
}

async function prepareWorkdir(agent: Agent): Promise<{ dir: string; image: string }> {
  const dir = workDir(agent.id);
  await mkdir(dir, { recursive: true });
  for (const f of ["main.tf", "variables.tf", "startup-script.sh.tftpl"]) {
    const src = path.join(gcpModuleDir(), f);
    await writeFile(path.join(dir, f), await readFile(src, "utf8"));
  }

  const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.picoclaw;
  const image = `${harness.image}:${agent.imageTag || "latest"}`;
  const bundle = generateAgentConfig({ ...agent, opencodeEnabled: false });
  let compose = bundle.dockerCompose;
  if (agent.harness === "zeroclaw" || agent.harness === "openclaw") {
    // Publica el dashboard/gateway solo en loopback de la VM para poder tunelizarlo
    // (SSH/cloudflared) sin abrir el puerto a internet.
    const port = webPortFor(agent.harness);
    compose = compose.replace(
      /^( {4}container_name: .*)$/m,
      `$1\n    ports:\n      - "127.0.0.1:${port}:${port}"`
    );
  }

  const regionDef = GCP_REGION_MAP[agent.region] ?? GCP_REGION_MAP[GCP_DEFAULT_REGION_ID];
  const tfvars = buildTfvars(agent, regionDef.region, regionDef.zone, image, bundle.envFile, compose);
  const tfvarsPath = path.join(dir, "terraform.tfvars");
  await writeFile(tfvarsPath, tfvars, { mode: 0o600 });
  await chmod(tfvarsPath, 0o600).catch(() => {});
  return { dir, image };
}

async function waitContainerHealthy(
  ip: string,
  container: string,
  deadlineMs: number,
  onFirstSsh?: () => Promise<void>
): Promise<boolean> {
  let sshReached = false;
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    const res = await sshRun(ip, "echo ok");
    if (res.ok) {
      if (!sshReached && onFirstSsh) {
        sshReached = true;
        await onFirstSsh().catch(() => {});
      }
      const inspect = await sshRun(
        ip,
        `sudo docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' ${container} 2>/dev/null || true`
      );
      const out = (inspect.stdout || "").trim();
      if (out.includes("healthy") || /^running\s*$/.test(out)) return true;
    }
    await new Promise((r) => setTimeout(r, 8000));
  }
  return false;
}

/**
 * Deploy asíncrono: crea la VM e2-micro con Terraform, espera a que el contenedor
 * quede healthy por SSH y actualiza el agente/eventos en la DB. Lo llama el POST /api/agents
 * sin await (el detalle hace polling de GET /api/agents/[id]).
 */
export async function launchGcpDeploy(agentId: string): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return;

  try {
    await prisma.agent.update({ where: { id: agentId }, data: { status: "provisioning", deployStep: 0 } });
    await addEvent(agentId, "info", "Modo GCP: generando .env, docker-compose.yml y terraform.tfvars en .af-gcp/");

    let prepared: { dir: string; image: string };
    try {
      prepared = await prepareWorkdir(agent);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `No se pudieron preparar los archivos de deploy: ${msg}`);
      return;
    }
    const { dir, image } = prepared;
    await addEvent(agentId, "info", `Ejecutando terraform init/apply (VM ${gcpMachineType(agent.harness)} · imagen ${image})`);

    const init = await runCmd(terraformBin(), ["init", "-input=false", "-no-color"], { cwd: dir, timeoutMs: 180_000 });
    if (!init.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `terraform init falló: ${init.error ?? "error desconocido"}`);
      return;
    }

    const apply = await runCmd(terraformBin(), ["apply", "-auto-approve", "-input=false", "-no-color"], {
      cwd: dir,
      timeoutMs: 600_000,
    });
    if (!apply.ok) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `terraform apply falló: ${apply.error ?? "error desconocido"}`);
      return;
    }

    const ipRes = await runCmd(terraformBin(), ["output", "-raw", "public_ip"], { cwd: dir, timeoutMs: 30_000 });
    const ip = ipRes.stdout.trim();
    if (!ip) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(agentId, "error", `Terraform no devolvió public_ip: ${ipRes.error ?? "vacío"}`);
      return;
    }

    await prisma.agent.update({ where: { id: agentId }, data: { publicIp: ip, deployStep: 2 } });
    await addEvent(agentId, "info", `VM creada en GCP (IP pública ${ip}). Esperando SSH y arranque del contenedor (instala Docker y baja la imagen en el primer boot)…`);

    const container = containerName(agent);
    const healthyTimeout = agent.harness === "hermes" ? 45 * 60_000 : 35 * 60_000;
    const healthy = await waitContainerHealthy(ip, container, healthyTimeout, async () => {
      await addEvent(agentId, "info", "SSH accesible. Instalando Docker y levantando contenedor en la VM…");
    });

    if (!healthy) {
      await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } });
      await addEvent(
        agentId,
        "error",
        `La VM está creada (${ip}) pero el contenedor no quedó healthy a tiempo. Revisá con: ssh ubuntu@${ip} 'sudo cat /var/log/af-bootstrap.log'`
      );
      return;
    }

    // ZeroClaw/OpenClaw: web UI -> credencial + túnel Cloudflare automático
    // para que el usuario no tenga que correr ningún comando en su terminal.
    let pairingCode: string | null = null;
    let webUrl: string | null = null;
    const webPort = webPortFor(agent.harness);
    if (webPort) {
      if (agent.harness === "zeroclaw") {
        const pairRes = await sshRun(ip, `sudo docker exec ${container} zeroclaw gateway get-paircode 2>&1 || true`);
        const m = (pairRes.stdout + "\n" + pairRes.stderr).match(/X-Pairing-Code:\s*([A-Za-z0-9_-]+)/);
        pairingCode = m?.[1] ?? null;
      } else {
        pairingCode = gatewayTokenFor(agent);
      }

      await addEvent(agentId, "info", "Levantando túnel Cloudflare para el dashboard web (URL pública temporal)…");
      const tunnelName = `af-tunnel-${agent.id.slice(0, 8)}`;
      await sshRun(
        ip,
        `sudo docker rm -f ${tunnelName} >/dev/null 2>&1 || true; sudo docker run -d --name ${tunnelName} --restart unless-stopped --network host cloudflare/cloudflared:latest tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:${webPort}`,
        120_000
      );
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        const logs = await sshRun(ip, `sudo docker logs ${tunnelName} 2>&1 || true`);
        const um = (logs.stdout + "\n" + logs.stderr).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
        if (um) {
          webUrl = um[0];
          break;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      if (!webUrl) {
        await addEvent(agentId, "warn", "No se pudo obtener la URL del túnel Cloudflare; el agente igual quedó online (podés acceder por SSH).");
      }
    }

    const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
    await prisma.agent.update({
      where: { id: agentId },
      data: { status: "running", deployStep: steps.length, publicIp: ip, webUrl, pairingCode },
    });
    if (webUrl) {
      await addEvent(agentId, "info", `Dashboard web publicado por túnel Cloudflare temporal: ${webUrl}`);
    }
    await addEvent(
      agentId,
      "success",
      `Agente "${agent.name}" online en GCP (${gcpMachineType(agent.harness)}, ${agent.region}) · IP ${ip} · SSH: ssh ubuntu@${ip} · contenedor ${container} healthy · volumen /data persistente.`
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.agent.update({ where: { id: agentId }, data: { status: "failed" } }).catch(() => {});
    await addEvent(agentId, "error", `Deploy GCP falló inesperadamente: ${msg}`).catch(() => {});
  }
}

export async function gcpContainerAction(agent: Agent, action: "stop" | "start" | "restart"): Promise<{ ok: boolean; error?: string }> {
  if (!agent.publicIp) return { ok: false, error: "El agente no tiene IP pública registrada" };
  const container = containerName(agent);
  const tunnelName = `af-tunnel-${agent.id.slice(0, 8)}`;
  let cmd: string;
  if (action === "stop") {
    cmd = `cd /opt/agent && sudo docker compose stop; sudo docker stop ${tunnelName} >/dev/null 2>&1 || true`;
  } else if (action === "restart") {
    cmd = `cd /opt/agent && sudo docker compose up -d --force-recreate; sudo docker start ${tunnelName} >/dev/null 2>&1 || true`;
  } else {
    cmd = `cd /opt/agent && sudo docker compose up -d; sudo docker start ${tunnelName} >/dev/null 2>&1 || true`;
  }
  const res = await sshRun(agent.publicIp, cmd, 90_000);
  if (!res.ok) return { ok: false, error: res.error };
  if (action !== "stop") {
    const healthy = await waitContainerHealthy(agent.publicIp, container, 60_000);
    if (!healthy) return { ok: false, error: "El contenedor se inició pero no quedó healthy a tiempo" };
  }
  return { ok: true };
}

export async function gcpDestroyAgent(agent: Agent): Promise<{ ok: boolean; error?: string }> {
  const dir = workDir(agent.id);
  if (existsSync(dir)) {
    if (!existsSync(path.join(dir, ".terraform"))) {
      await runCmd(terraformBin(), ["init", "-input=false", "-no-color"], { cwd: dir, timeoutMs: 180_000 });
    }
    const destroy = await runCmd(terraformBin(), ["destroy", "-auto-approve", "-input=false", "-no-color"], {
      cwd: dir,
      timeoutMs: 300_000,
    });
    if (!destroy.ok) return { ok: false, error: destroy.error };
  } else if (agent.publicIp) {
    // Fallback si se perdió el directorio de estado: borrar por gcloud CLI.
    const project = process.env.GCP_PROJECT_ID || "agent-factory-nc-2026";
    const rf = GCP_REGION_MAP[agent.region] ?? GCP_REGION_MAP[GCP_DEFAULT_REGION_ID];
    const name = `af-${agent.harness}-${agent.id.slice(0, 8)}`;
    await runCmd(
      "gcloud",
      ["compute", "instances", "delete", name, `--zone=${rf.zone}`, `--project=${project}`, "--quiet"],
      { timeoutMs: 180_000 }
    );
  }
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  return { ok: true };
}
