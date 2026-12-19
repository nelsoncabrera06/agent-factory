import { prisma } from "@/lib/db";
import { HttpError, requireUser, requireWritableUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { PROVIDERS, REGIONS } from "@/lib/catalog";
import { deployLocalAgent, removeLocalAgent } from "@/lib/local-docker";
import { gcpDestroyAgent } from "@/lib/gcp-provisioner";
import { homelabDestroyAgent, launchHomelabDeploy } from "@/lib/homelab";
import { enqueueJob, isWorkerMode } from "@/lib/jobs";

interface Ctx {
  params: Promise<{ id: string }>;
}

async function ownedAgent(userId: string, id: string) {
  const agent = await prisma.agent.findUnique({ where: { id } });
  if (!agent || agent.userId !== userId) throw new HttpError(404, "Agente no encontrado");
  return agent;
}

export async function GET(_req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    const synced = await syncAgent(agent);
    const events = await prisma.agentEvent.findMany({ where: { agentId: id }, orderBy: { createdAt: "asc" } });
    return ok({ agent: synced, events });
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    const body = await readJson(req);

    const data: Record<string, unknown> = {};
    if (body.clearPairing === true) data.pairingCode = null;
    if (typeof body.name === "string") {
      const name = str(body.name, 60);
      if (name.length < 2) throw new HttpError(400, "Nombre inválido");
      data.name = name;
    }
    if (typeof body.notes === "string") data.notes = str(body.notes, 500);
    if (typeof body.opencodeEnabled === "boolean") data.opencodeEnabled = body.opencodeEnabled;
    if (typeof body.modelId === "string" && str(body.modelId, 120)) {
      const provider = PROVIDERS[agent.modelProvider];
      const modelId = str(body.modelId, 120);
      const allowed = !provider || provider.models.some((m) => m.id === modelId);
      if (!allowed) throw new HttpError(400, "Modelo no permitido para este proveedor");
      data.modelId = modelId;
    }

    if (Object.keys(data).length === 0) throw new HttpError(400, "Nada para actualizar");
    const updated = await prisma.agent.update({ where: { id: agent.id }, data });
    await prisma.agentEvent.create({
      data: { agentId: agent.id, level: "info", message: "Configuración actualizada desde el panel" },
    });
    const regionProvider = REGIONS.find((r) => r.id === updated.region)?.provider ?? "hetzner";
    if (regionProvider === "homelab" && updated.status === "running") {
      if (isWorkerMode()) {
        await enqueueJob("deploy", updated.id);
        await prisma.agentEvent.create({
          data: { agentId: agent.id, level: "info", message: "Nueva configuración encolada para el worker (POCO)…" },
        });
      } else {
        await prisma.agentEvent.create({
          data: { agentId: agent.id, level: "info", message: "Aplicando nueva configuración en el homelab (re-escribiendo archivos por SSH)…" },
        });
        void launchHomelabDeploy(updated.id);
      }
    }
    if (regionProvider === "local" && updated.status === "running") {
      const res = await deployLocalAgent(updated, { recreate: true });
      await prisma.agentEvent.create({
        data: {
          agentId: agent.id,
          level: res.ok ? "success" : "error",
          message: res.ok
            ? "Contenedor recreado en local con la nueva configuración · healthcheck OK."
            : `No se pudo aplicar la config en el contenedor local: ${res.error ?? "error desconocido"}`,
        },
      });
    }
    return ok({ agent: updated });
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    const regionProvider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
    if (regionProvider === "gcp") {
      const res = await gcpDestroyAgent(agent);
      if (!res.ok) return fail(res.error ?? "No se pudo destruir la VM en GCP", 500);
    }
    if (regionProvider === "homelab") {
      if (isWorkerMode()) {
        await enqueueJob("destroy", agent.id, { agent });
        await prisma.agent.delete({ where: { id: agent.id } });
        return ok({ ok: true });
      }
      const res = await homelabDestroyAgent(agent);
      if (!res.ok) return fail(res.error ?? "No se pudo destruir el agente en el homelab", 500);
    }
    if (regionProvider === "local") {
      const res = await removeLocalAgent(agent);
      if (!res.ok) {
        console.error("[local-docker] no se pudo eliminar contenedor:", res.error);
      }
    }
    await prisma.agent.delete({ where: { id: agent.id } });
    return ok({ ok: true });
  });
}
