import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { ok, readJson, str, withErrors } from "@/lib/api";
import { PROVIDERS } from "@/lib/catalog";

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
    const user = await requireUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    const body = await readJson(req);

    const data: Record<string, unknown> = {};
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
    return ok({ agent: updated });
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    await prisma.agent.delete({ where: { id: agent.id } });
    return ok({ ok: true });
  });
}
