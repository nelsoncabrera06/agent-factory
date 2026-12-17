import "server-only";
import type { Agent } from "@prisma/client";
import { prisma } from "./db";
import { localDeployExists } from "./local-docker";
import {
  CHANNELS,
  DEPLOY_STEPS,
  HARNESSES,
  PROVIDERS,
  REGIONS,
  STEP_MS,
  type ChannelId,
  type HarnessId,
} from "./catalog";

export function totalDeployMs(harness: string): number {
  const steps = DEPLOY_STEPS[harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
  return steps.length * STEP_MS;
}

export function progressPercent(agent: Pick<Agent, "harness" | "status" | "deployStartedAt">): number {
  if (agent.status === "running" || agent.status === "stopped") return 100;
  if (agent.status === "queued") return 3;
  const elapsed = Date.now() - new Date(agent.deployStartedAt).getTime();
  return Math.min(97, Math.max(3, Math.round((elapsed / totalDeployMs(agent.harness)) * 100)));
}

/**
 * El "provisioner" demo avanza la máquina de estados según el tiempo transcurrido.
 * No hay worker externo: cada vez que se lee un agente se sincronizan pasos y eventos.
 * En producción se reemplaza por el disparador real de Terraform/Actions.
 */
export async function syncAgent(agent: Agent): Promise<Agent> {
  const regionProvider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
  // En GCP/homelab el estado lo actualiza el deploy asíncrono: no simular.
  if (regionProvider === "gcp" || regionProvider === "homelab") return agent;
  if (regionProvider === "local") {
    // En local-docker todo agente corriendo/detenido debe tener su deploy real en disco.
    // Los agentes demo del seed no lo tienen: se marcan como fallidos una sola vez.
    if ((agent.status === "running" || agent.status === "stopped") && !localDeployExists(agent)) {
      const [updated] = await prisma.$transaction([
        prisma.agent.update({ where: { id: agent.id }, data: { status: "failed", deployStep: 0 } }),
        prisma.agentEvent.create({
          data: {
            agentId: agent.id,
            level: "warn",
            message:
              "Modo local-docker: este agente no tiene contenedor local (datos demo). Creá uno nuevo desde el wizard para desplegarlo de verdad.",
          },
        }),
      ]);
      return updated;
    }
    return agent;
  }
  if (agent.status !== "queued" && agent.status !== "provisioning") return agent;
  const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
  const elapsed = Date.now() - new Date(agent.deployStartedAt).getTime();
  const targetStep = Math.min(steps.length, Math.floor(elapsed / STEP_MS) + 1);
  const done = elapsed >= totalDeployMs(agent.harness);

  if (targetStep <= agent.deployStep && !done) return agent;

  const region = REGIONS.find((r) => r.id === agent.region)?.label ?? agent.region;
  const provider = PROVIDERS[agent.modelProvider]?.name ?? agent.modelProvider;
  const channel = CHANNELS[agent.channel as ChannelId]?.name ?? agent.channel;
  const harness = HARNESSES[agent.harness as HarnessId];

  const vars: Record<string, string> = {
    region,
    provider,
    model: agent.modelId,
    channel,
    image: `${harness?.image ?? "agent"}:${agent.imageTag}`,
  };

  const lines: string[] = [];
  for (let i = agent.deployStep; i < targetStep; i++) {
    lines.push(steps[i].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ""));
  }

  if (done) {
    lines.push(
      `Agente "${agent.name}" online en ${region}. Escuchando por ${channel}. Runtime read-only, volumen /data persistente.`
    );
  }

  const status = done ? "running" : "provisioning";
  const [updated] = await prisma.$transaction([
    prisma.agent.update({
      where: { id: agent.id },
      data: { status, deployStep: done ? steps.length : targetStep },
    }),
    prisma.agentEvent.createMany({
      data: lines.map((message, idx) => ({
        agentId: agent.id,
        level: done && idx === lines.length - 1 ? "success" : "info",
        message,
        createdAt: new Date(new Date(agent.deployStartedAt).getTime() + (agent.deployStep + idx + 1) * STEP_MS - 50),
      })),
    }),
  ]);

  return updated;
}

export async function syncAgents(agents: Agent[]): Promise<Agent[]> {
  return Promise.all(agents.map((a) => syncAgent(a)));
}
