import { prisma } from "@/lib/db";
import { HttpError, requireUser, requireWritableUser } from "@/lib/auth";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { listPendingOpenClawDevices, approveOpenClawDevice } from "@/lib/openclaw-devices";
import { isWorkerMode } from "@/lib/jobs";

interface Ctx {
  params: Promise<{ id: string }>;
}

async function ownedAgent(userId: string, id: string) {
  const agent = await prisma.agent.findUnique({ where: { id } });
  if (!agent || agent.userId !== userId) throw new HttpError(404, "Agente no encontrado");
  return agent;
}

/** Lista navegadores pendientes de aprobación del Control UI de OpenClaw. */
export async function GET(_req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    if (agent.harness !== "openclaw") return ok({ pending: [] });
    if (isWorkerMode()) return ok({ pending: [], detail: "Aprobación de navegadores no disponible en modo worker todavía" });
    const res = await listPendingOpenClawDevices(agent);
    return ok({ pending: res.pending, detail: res.ok ? undefined : res.detail });
  });
}

/** Aprueba un navegador puntual: { requestId }. */
export async function POST(req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const { id } = await ctx.params;
    const agent = await ownedAgent(user.id, id);
    const body = await readJson(req);
    const requestId = str(body.requestId, 120);
    if (!requestId) return fail("Falta requestId");
    if (isWorkerMode()) return fail("Aprobación de navegadores no disponible en modo worker todavía", 501);
    const res = await approveOpenClawDevice(agent, requestId);
    if (!res.ok) return fail(res.detail ?? "No se pudo aprobar el navegador", 500);
    await prisma.agentEvent.create({
      data: { agentId: agent.id, level: "info", message: `Navegador aprobado para el Control UI (${requestId.slice(0, 8)}…).` },
    });
    return ok({ approved: true, requestId });
  });
}
