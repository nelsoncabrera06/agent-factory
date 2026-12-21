import { prisma } from "@/lib/db";
import { HttpError, requireWritableUser } from "@/lib/auth";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { PaddleError, cancelPaddleSubscription } from "@/lib/paddle";

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const subscriptionId = str(body.subscriptionId, 60);
    const when = body.when === "immediately" ? "immediately" : "period_end";
    if (!subscriptionId) return fail("Suscripción inválida");

    const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.userId !== user.id) throw new HttpError(404, "Suscripción no encontrada");
    if (sub.status === "canceled") return fail("La suscripción ya está cancelada");

    try {
      const data = await cancelPaddleSubscription(sub.paddleSubscriptionId, when);
      const status = typeof data.status === "string" && data.status ? data.status : sub.status;
      const cancelAtPeriodEnd = when === "period_end" || data.scheduled_change?.action === "cancel";
      const periodEnd = data.current_billing_period?.ends_at ? new Date(data.current_billing_period.ends_at) : null;

      await prisma.subscription.update({
        where: { id: sub.id },
        data: {
          status,
          cancelAtPeriodEnd,
          ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        },
      });

      if (status === "canceled" && sub.agentId) {
        const agent = await prisma.agent.findUnique({ where: { id: sub.agentId } });
        if (agent && agent.status !== "stopped" && agent.status !== "pending_payment" && agent.status !== "failed") {
          await prisma.$transaction([
            prisma.agent.update({ where: { id: agent.id }, data: { status: "stopped" } }),
            prisma.agentEvent.create({
              data: {
                agentId: agent.id,
                level: "warn",
                message: "Suscripción cancelada: agente detenido. Los datos en /data se conservan.",
              },
            }),
          ]);
        }
      }

      return ok({ subscription: { id: sub.id, status, cancelAtPeriodEnd } });
    } catch (e) {
      if (e instanceof PaddleError) return fail(e.message, 502);
      throw e;
    }
  });
}
