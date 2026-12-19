import type { Job } from "@prisma/client";
import { prisma } from "./db";

export type JobType = "deploy" | "action" | "destroy";

/** En Vercel con DEPLOY_MODE=worker el panel encola trabajos en Turso y el worker del POCO los ejecuta. */
export function isWorkerMode(): boolean {
  return process.env.DEPLOY_MODE === "worker";
}

export async function enqueueJob(type: JobType, agentId: string, payload?: unknown): Promise<Job> {
  return prisma.job.create({
    data: {
      type,
      agentId,
      payload: payload === undefined ? null : JSON.stringify(payload),
    },
  });
}

/** Toma atómicamente el próximo job pendiente (un solo worker, pero seguro ante reintentos/carreras). */
export async function claimNextJob(workerId: string): Promise<Job | null> {
  const candidate = await prisma.job.findFirst({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
  });
  if (!candidate) return null;
  const claimed = await prisma.job.updateMany({
    where: { id: candidate.id, status: "pending" },
    data: { status: "running", worker: workerId, startedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return null;
  return prisma.job.findUnique({ where: { id: candidate.id } });
}

export async function finishJob(jobId: string, ok: boolean, error?: string): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: ok ? "done" : "failed",
      error: error ? error.slice(0, 2000) : null,
      finishedAt: new Date(),
    },
  });
}

/** Al arrancar el worker, devuelve a pending los jobs que quedaron "running" de una corrida anterior. */
export async function resetStaleJobs(): Promise<number> {
  const res = await prisma.job.updateMany({
    where: { status: "running" },
    data: { status: "pending", worker: null, startedAt: null, error: "Reintentado tras reinicio del worker" },
  });
  return res.count;
}
