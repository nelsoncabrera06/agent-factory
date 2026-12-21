import { prisma } from "@/lib/db";
import { HttpError, requireWritableUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { DEPLOY_STEPS, REGIONS, type HarnessId } from "@/lib/catalog";
import { deployLocalAgent, stopLocalAgent } from "@/lib/local-docker";
import { gcpContainerAction } from "@/lib/gcp-provisioner";
import { homelabContainerAction } from "@/lib/homelab";
import { enqueueJob, isWorkerMode } from "@/lib/jobs";
import { isAdminRole } from "@/lib/roles";
import { hasActiveSubscriptionForAgent } from "@/lib/paddle";

interface Ctx {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const { id } = await ctx.params;
    const found = await prisma.agent.findUnique({ where: { id } });
    if (!found || found.userId !== user.id) throw new HttpError(404, "Agente no encontrado");
    const agent = await syncAgent(found);

    const body = await readJson(req);
    const action = str(body.action, 20);
    if (!isAdminRole(user.role) && (action === "start" || action === "restart")) {
      const active = await hasActiveSubscriptionForAgent(agent.id, user.id);
      if (!active) return fail("Tu suscripción no está activa. Renovala desde Facturación para poder iniciar el agente.", 402);
    }
    const now = new Date();
    const regionProvider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";

    if (regionProvider === "gcp") {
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

    if (regionProvider === "homelab") {
      const isMoto = agent.region === "homelab-moto";
      const isTermux = agent.region === "homelab-termux";
      const place = isMoto ? "el Moto G3" : isTermux ? "el POCO X3 (Termux)" : "el homelab";
      if (isWorkerMode()) {
        if (action === "stop") {
          if (agent.status !== "running") return fail("El agente no está corriendo");
          await enqueueJob("action", id, { action });
          await prisma.agentEvent.create({
            data: { agentId: id, level: "info", message: `Detención encolada para el worker (${place})…` },
          });
          return ok({ agent });
        }
        if (action === "start" || action === "restart") {
          if (agent.status === "queued" || agent.status === "provisioning") return fail("El agente ya se está desplegando");
          const updated = await prisma.agent.update({
            where: { id },
            data: { status: "queued", deployStep: 0, deployStartedAt: now },
          });
          await enqueueJob("action", id, { action });
          await prisma.agentEvent.create({
            data: {
              agentId: id,
              level: "info",
              message: `${action === "restart" ? "Reinicio" : "Arranque"} encolado para el worker (${place})…`,
            },
          });
          return ok({ agent: updated });
        }
        return fail("Acción inválida");
      }
      if (action === "stop") {
        if (agent.status !== "running") return fail("El agente no está corriendo");
        const res = await homelabContainerAction(agent, "stop");
        if (!res.ok) return fail(res.error ?? `No se pudo detener ${isMoto || isTermux ? "el proceso" : "el contenedor"} en ${place}`, 500);
        const updated = await prisma.agent.update({ where: { id }, data: { status: "stopped" } });
        await prisma.agentEvent.create({
          data: {
            agentId: id,
            level: "warn",
            message: isMoto
              ? "Proceso ZeroClaw detenido en el Moto G3 (datos en ./data se conservan)."
              : isTermux
                ? "Gateway Hermes detenido en el POCO X3 con Termux (datos en ./data se conservan)."
                : "Contenedor detenido en el homelab (docker compose stop; el volumen ./data se conserva).",
          },
        });
        return ok({ agent: updated });
      }
      if (action === "start" || action === "restart") {
        if (agent.status === "queued" || agent.status === "provisioning") return fail("El agente ya se está desplegando");
        const res = await homelabContainerAction(agent, action === "restart" ? "restart" : "start");
        if (!res.ok) return fail(res.error ?? `No se pudo iniciar ${isMoto || isTermux ? "el proceso" : "el contenedor"} en ${place}`, 500);
        const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
        const updated = await prisma.agent.update({
          where: { id },
          data: { status: "running", deployStep: steps.length, deployStartedAt: now },
        });
        await prisma.agentEvent.create({
          data: {
            agentId: id,
            level: "success",
            message: isMoto
              ? action === "restart"
                ? "Proceso ZeroClaw reiniciado en el Moto G3 (config regenerada) · gateway /health OK."
                : "Proceso ZeroClaw iniciado en el Moto G3 · gateway /health OK."
              : isTermux
                ? action === "restart"
                  ? "Gateway Hermes reiniciado en el POCO X3 con Termux · proceso vivo."
                  : "Gateway Hermes iniciado en el POCO X3 con Termux · proceso vivo."
                : action === "restart"
                ? "Contenedor recreado en el homelab (docker compose up -d --force-recreate) · healthcheck OK."
                : "Contenedor iniciado en el homelab (docker compose up -d) · healthcheck OK.",
          },
        });
        return ok({ agent: updated });
      }
      return fail("Acción inválida");
    }

    if (regionProvider === "local") {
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
