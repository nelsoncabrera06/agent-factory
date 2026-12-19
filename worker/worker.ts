import "./bootstrap";
import os from "node:os";
import type { Agent, Job } from "@prisma/client";
import { prisma } from "../src/lib/db";
import { claimNextJob, finishJob, resetStaleJobs } from "../src/lib/jobs";
import { homelabContainerAction, homelabDestroyAgent, launchHomelabDeploy } from "../src/lib/homelab";
import { DEPLOY_STEPS, HOMELAB_MOTO_REGION_ID, HOMELAB_TERMUX_REGION_ID, REGIONS, type HarnessId } from "../src/lib/catalog";

const POLL_MS = Number(process.env.WORKER_POLL_MS || 15000);

function log(msg: string) {
  console.log(`[worker ${new Date().toISOString()}] ${msg}`);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function addEvent(agentId: string, level: string, message: string) {
  await prisma.agentEvent.create({ data: { agentId, level, message } }).catch(() => {});
}

async function handleDeploy(job: Job): Promise<void> {
  const agent = await prisma.agent.findUnique({ where: { id: job.agentId } });
  if (!agent) {
    log(`deploy ${job.id}: agente ${job.agentId} ya no existe, salteado`);
    return;
  }
  log(`deploy ${job.id}: agente ${agent.id} (${agent.harness} @ ${agent.region})`);
  await launchHomelabDeploy(agent.id);
  const after = await prisma.agent.findUnique({ where: { id: agent.id } });
  if (after?.status === "failed") {
    throw new Error("El deploy falló (ver eventos del agente)");
  }
  log(`deploy ${job.id}: agente ${agent.id} -> ${after?.status ?? "eliminado"}`);
}

async function handleAction(job: Job): Promise<void> {
  const payload = job.payload ? (JSON.parse(job.payload) as { action?: "start" | "stop" | "restart" }) : {};
  const action = payload.action;
  if (action !== "start" && action !== "stop" && action !== "restart") throw new Error("Acción inválida en payload");
  const agent = await prisma.agent.findUnique({ where: { id: job.agentId } });
  if (!agent) {
    log(`action ${job.id}: agente ${job.agentId} ya no existe, salteado`);
    return;
  }
  const regionProvider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
  if (regionProvider !== "homelab") throw new Error(`Región ${agent.region} no soportada por el worker`);
  const isMoto = agent.region === HOMELAB_MOTO_REGION_ID;
  const isTermux = agent.region === HOMELAB_TERMUX_REGION_ID;
  const place = isMoto ? "el Moto G3" : isTermux ? "el POCO X3 (Termux)" : "el homelab";
  log(`action ${job.id}: ${action} agente ${agent.id} (${agent.region})`);

  const res = await homelabContainerAction(agent, action);
  if (!res.ok) {
    await addEvent(
      agent.id,
      "error",
      `No se pudo ${action === "stop" ? "detener" : action === "restart" ? "reiniciar" : "iniciar"} ${isMoto || isTermux ? "el proceso" : "el contenedor"} en ${place}: ${res.error ?? "error desconocido"}`
    );
    if (action !== "stop" && agent.status !== "running") {
      await prisma.agent.update({ where: { id: agent.id }, data: { status: "stopped" } }).catch(() => {});
    }
    throw new Error(res.error ?? "acción falló");
  }

  if (action === "stop") {
    await prisma.agent.update({ where: { id: agent.id }, data: { status: "stopped" } });
    await addEvent(
      agent.id,
      "warn",
      isMoto
        ? "Proceso ZeroClaw detenido en el Moto G3 (datos en ./data se conservan)."
        : isTermux
          ? "Gateway detenido en el POCO X3 con Termux (datos en ./data se conservan)."
          : "Contenedor detenido en el homelab (docker compose stop; el volumen ./data se conserva)."
    );
    return;
  }

  const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
  await prisma.agent.update({
    where: { id: agent.id },
    data: { status: "running", deployStep: steps.length, deployStartedAt: new Date() },
  });
  await addEvent(
    agent.id,
    "success",
    isMoto
      ? action === "restart"
        ? "Proceso ZeroClaw reiniciado en el Moto G3 (config regenerada) · gateway /health OK."
        : "Proceso ZeroClaw iniciado en el Moto G3 · gateway /health OK."
      : isTermux
        ? action === "restart"
          ? "Agente reiniciado en el POCO X3 con Termux · proceso vivo."
          : "Agente iniciado en el POCO X3 con Termux · proceso vivo."
        : action === "restart"
          ? "Contenedor recreado en el homelab (docker compose up -d --force-recreate) · healthcheck OK."
          : "Contenedor iniciado en el homelab (docker compose up -d) · healthcheck OK."
  );
}

async function handleDestroy(job: Job): Promise<void> {
  const payload = job.payload ? (JSON.parse(job.payload) as { agent?: Agent }) : {};
  const agent = payload.agent;
  if (!agent) throw new Error("Falta snapshot del agente en payload");
  log(`destroy ${job.id}: agente ${agent.id} (${agent.harness} @ ${agent.region})`);
  const res = await homelabDestroyAgent(agent);
  if (!res.ok) throw new Error(res.error ?? "destroy falló");
  log(`destroy ${job.id}: agente ${agent.id} eliminado del nodo`);
}

async function processJob(job: Job): Promise<void> {
  try {
    if (job.type === "deploy") await handleDeploy(job);
    else if (job.type === "action") await handleAction(job);
    else if (job.type === "destroy") await handleDestroy(job);
    else throw new Error(`Tipo de job desconocido: ${job.type}`);
    await finishJob(job.id, true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log(`job ${job.id} (${job.type}) FALLÓ: ${msg}`);
    await finishJob(job.id, false, msg).catch(() => {});
  }
}

async function main() {
  const workerId = `${os.hostname()}-${process.pid}`;
  log(`iniciado ${workerId} · TERMUX_LOCAL=${process.env.TERMUX_LOCAL === "1" ? "1" : "0"} · poll=${POLL_MS}ms`);
  const reset = await resetStaleJobs();
  if (reset > 0) log(`${reset} job(s) que habían quedado "running" volvieron a pending`);

  let stopping = false;
  const stop = () => {
    log("señal de cierre recibida; terminando…");
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (!stopping) {
    let job: Job | null = null;
    try {
      job = await claimNextJob(workerId);
    } catch (e) {
      log(`error consultando cola: ${e instanceof Error ? e.message : String(e)}`);
      await sleep(Math.max(POLL_MS, 5000));
      continue;
    }
    if (!job) {
      await sleep(POLL_MS);
      continue;
    }
    await processJob(job);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("[worker] error fatal:", e);
  process.exit(1);
});
