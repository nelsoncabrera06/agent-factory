import { prisma } from "@/lib/db";
import { HttpError, requireWritableUser } from "@/lib/auth";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { PLANS, type PlanTier } from "@/lib/catalog";
import { PaddleError, createPaddleCheckout, isPaddleSandbox } from "@/lib/paddle";
import { isAdminRole } from "@/lib/roles";

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);

    try {
      // Pagar la suscripción de un agente existente en estado pending_payment.
      const agentId = str(body.agentId, 60);
      if (agentId) {
        const agent = await prisma.agent.findUnique({ where: { id: agentId } });
        if (!agent || agent.userId !== user.id) throw new HttpError(404, "Agente no encontrado");
        if (agent.status !== "pending_payment") return fail("Este agente no tiene un pago pendiente");
        const tier = (agent.planTier as PlanTier) in PLANS ? (agent.planTier as PlanTier) : "lite";
        const checkout = await createPaddleCheckout({ planTier: tier, userId: user.id, agentId: agent.id });
        return ok({ url: checkout.url });
      }

      // Prueba de checkout en sandbox (solo admin): suscripción sin agente, para validar el webhook.
      if (body.test === true) {
        if (!isAdminRole(user.role)) throw new HttpError(403, "Solo administradores");
        if (!isPaddleSandbox()) return fail("El checkout de prueba solo está disponible en sandbox");
        const tier = str(body.planTier, 10) as PlanTier;
        if (!PLANS[tier]) return fail("Plan inválido");
        const checkout = await createPaddleCheckout({ planTier: tier, userId: user.id, test: true });
        return ok({ url: checkout.url });
      }

      return fail("Datos inválidos");
    } catch (e) {
      if (e instanceof PaddleError) return fail(e.message, 502);
      throw e;
    }
  });
}
