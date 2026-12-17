import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { DEPLOY_STEPS, type HarnessId } from "@/lib/catalog";
import { deployLocalAgent, isLocalDockerMode, stopLocalAgent } from "@/lib/local-docker";
import { gcpContainerAction, isGcpMode } from "@/lib/gcp-provisioner";

interface Ctx {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const found = await prisma.agent.findUnique({ where: { id } });
    if (!found || found.userId !== user.id) throw new HttpError(404, "Agente no encontrado");
    const agent = await syncAgent(found);

    const body = await readJson(req);
    const action = str(body.action, 20);
    const now = new Date();

    if (isGcpMode()) {
      if (action === "stop") {
        if (agent.status !== "running") return fail("El agente no está corriendo");
        const res = await gcpContainerAction(agent, "stop");
        if (!res.ok) return fail(res.error ?? "No se pudo detener el contenedor", 500);
        const updated = await prisma.agent.update({ where: { id }, data: { status: "stopped" } });
        await prisma.agentEvent.create({
          data: { agentId: id, level: "warn", message: "Contenedor detenido en la VM GCP (docker compose stop; el volumen /data se conserva)." },
        });
        return ok({ agent: updated });
      }
      if (action === "start" || action === "restart") {
        if (agent.status === "queued" || agent.status === "provisioning") return fail("El agente ya se está desplegando");
        const res = await gcpContainerAction(agent, action === "restart" ? "restart" : "start");
        if (!res.ok) return fail(res.error ?? "No se pudo iniciar el contenedor en GCP", 500);
        const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
        const updated = await prisma.agent.update({
          where: { id },
          data: { status: "running", deployStep: steps.length, deployStartedAt: now },
        });
        await prisma.agentEvent.create({
          data: {
            agentId: id,
            level: "success",
            message:
              action === "restart"
                ? "Contenedor recreado en la VM GCP (docker compose up -d --force-recreate) · healthcheck OK."
                : "Contenedor iniciado en la VM GCP (docker compose up -d) · healthcheck OK.",
          },
        });
        return ok({ agent: updated });
      }
      return fail("Acción inválida");
    }

    if (isLocalDockerMode()) {
      if (action === "stop") {
        if (agent.status !== "running") return fail("El agente no está corriendo");
        const res = await stopLocalAgent(agent);
        if (!res.ok) return fail(res.error ?? "No se pudo detener el contenedor", 500);
        const updated = await prisma.agent.update({ where: { id }, data: { status: "stopped" } });
        await prisma.agentEvent.create({
          data: { agentId: id, level: "warn", message: "Contenedor detenido con docker compose stop (el volumen /data se conserva)." },
        });
        return ok({ agent: updated });
      }

      if (action === "start" || action === "restart") {
        if (agent.status === "queued" || agent.status === "provisioning") {
          return fail("El agente ya se está desplegando");
        }
        const res = await deployLocalAgent(agent, { recreate: action === "restart" });
        if (!res.ok) return fail(res.error ?? "No se pudo iniciar el contenedor", 500);
        const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
        const updated = await prisma.agent.update({
          where: { id },
          data: { status: "running", deployStep: steps.length, deployStartedAt: now },
        });
        await prisma.agentEvent.create({
          data: {
            agentId: id,
            level: "success",
            message:
              action === "restart"
                ? "Contenedor recreado con docker compose up -d --force-recreate · healthcheck OK."
                : "Contenedor iniciado con docker compose up -d · healthcheck OK.",
          },
        });
        return ok({ agent: updated });
      }

      return fail("Acción inválida");
    }

    if (action === "stop") {
      if (agent.status !== "running") return fail("El agente no está corriendo");
      const updated = await prisma.agent.update({ where: { id }, data: { status: "stopped" } });
      await prisma.agentEvent.create({
        data: { agentId: id, level: "warn", message: "Detenido por el usuario (el volumen /data se conserva)." },
      });
      return ok({ agent: updated });
    }

    if (action === "start" || action === "restart") {
      if (agent.status === "queued" || agent.status === "provisioning") {
        return fail("El agente ya se está desplegando");
      }
      const updated = await prisma.agent.update({
        where: { id },
        data: { status: "queued", deployStep: 0, deployStartedAt: now },
      });
      await prisma.agentEvent.create({
        data: {
          agentId: id,
          message: action === "restart" ? "Reinicio solicitado: recreando contenedor con la misma imagen" : "Arranque solicitado: montando volumen /data existente",
        },
      });
      return ok({ agent: updated });
    }

    return fail("Acción inválida");
  });
}
