import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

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
