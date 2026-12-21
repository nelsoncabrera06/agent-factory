import { prisma } from "@/lib/db";
import { ok, fail } from "@/lib/api";
import { PLANS, type PlanTier } from "@/lib/catalog";
import { getPaddleConfig, tierForPriceId, verifyPaddleSignature } from "@/lib/paddle";

type Obj = Record<string, unknown>;

function asObj(v: unknown): Obj | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
}

function asStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function planLabel(tier: string): string {
  const name = PLANS[tier as PlanTier]?.name ?? tier;
  return `Plan ${name}`;
}

async function activateAgentIfPending(agentId: string, userId: string, planTier: string) {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent || agent.userId !== userId) return;
  if (agent.status !== "pending_payment") return;
  await prisma.$transaction([
    prisma.agent.update({
      where: { id: agent.id },
      data: { status: "queued", deployStartedAt: new Date(), deployStep: 0 },
    }),
    prisma.agentEvent.create({
      data: {
        agentId: agent.id,
        level: "success",
        message: `Pago confirmado con Paddle · ${planLabel(planTier)} activo (${agent.monthlyPriceCents ? `$${(agent.monthlyPriceCents / 100).toFixed(2)}` : ""}/mes). Iniciando deploy.`,
      },
    }),
  ]);
}

async function handleSubscriptionEvent(data: Obj, eventType: string) {
  const subId = asStr(data.id);
  const status = asStr(data.status);
  if (!subId || !status) return;

  const custom = asObj(data.custom_data) ?? {};
  const firstItem = asObj(Array.isArray(data.items) ? data.items[0] : null);
  const priceId = asStr(asObj(firstItem?.price)?.id) ?? "";
  const planTier = asStr(custom.planTier) ?? tierForPriceId(priceId) ?? "lite";
  const period = asObj(data.current_billing_period);
  const periodEnd = asStr(period?.ends_at) ? new Date(asStr(period?.ends_at)!) : null;
  const scheduled = asObj(data.scheduled_change);
  const cancelAtPeriodEnd = asStr(scheduled?.action) === "cancel";
  const customerId = asStr(data.customer_id);

  const existing = await prisma.subscription.findUnique({ where: { paddleSubscriptionId: subId } });

  let userId = existing?.userId ?? null;
  let agentId = existing?.agentId ?? null;

  if (!userId) {
    const candidate = asStr(custom.userId);
    if (candidate) {
      const user = await prisma.user.findUnique({ where: { id: candidate }, select: { id: true } });
      if (user) userId = user.id;
    }
  }
  if (!userId) {
    console.warn(`[paddle] ${eventType} ${subId}: sin userId en custom_data, se ignora`);
    return;
  }
  if (!agentId) {
    const candidate = asStr(custom.agentId);
    if (candidate) {
      const agent = await prisma.agent.findUnique({ where: { id: candidate }, select: { id: true, userId: true } });
      if (agent && agent.userId === userId) agentId = agent.id;
    }
  }

  if (!existing) {
    await prisma.subscription.create({
      data: {
        userId,
        agentId,
        paddleSubscriptionId: subId,
        paddleCustomerId: customerId,
        priceId: priceId || "unknown",
        planTier,
        status,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd,
      },
    });
  } else {
    await prisma.subscription.update({
      where: { id: existing.id },
      data: {
        ...(agentId ? { agentId } : {}),
        ...(customerId ? { paddleCustomerId: customerId } : {}),
        ...(priceId ? { priceId } : {}),
        planTier,
        status,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd,
      },
    });
  }

  const prevStatus = existing?.status;
  if (agentId) {
    if ((status === "active" || status === "trialing") && prevStatus !== "active" && prevStatus !== "trialing") {
      await activateAgentIfPending(agentId, userId, planTier);
    }
    if (status === "past_due" && prevStatus !== "past_due") {
      await prisma.agentEvent.create({
        data: {
          agentId,
          level: "warn",
          message: "Pago rechazado (past_due). Actualizá el método de pago en Paddle para evitar la suspensión del agente.",
        },
      }).catch(() => {});
    }
    if (status === "canceled" && prevStatus !== "canceled") {
      const agent = await prisma.agent.findUnique({ where: { id: agentId } });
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
  }
}

async function handleTransactionCompleted(data: Obj) {
  const txnId = asStr(data.id);
  if (!txnId) return;
  const custom = asObj(data.custom_data) ?? {};
  const userId = asStr(custom.userId);
  if (!userId) {
    console.warn(`[paddle] transaction.completed ${txnId}: sin userId en custom_data`);
    return;
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) {
    console.warn(`[paddle] transaction.completed ${txnId}: usuario ${userId} no existe`);
    return;
  }

  const items = Array.isArray(data.items) ? data.items : [];
  const firstItem = asObj(items[0]);
  const priceId = asStr(asObj(firstItem?.price)?.id) ?? "";
  const planTier = asStr(custom.planTier) ?? tierForPriceId(priceId) ?? "lite";
  const agentIdCandidate = asStr(custom.agentId);
  const agent = agentIdCandidate
    ? await prisma.agent.findUnique({ where: { id: agentIdCandidate }, select: { id: true, userId: true, name: true } })
    : null;
  const agentId = agent && agent.userId === userId ? agent.id : null;

  const totals = asObj(asObj(data.details)?.totals);
  const totalRaw = Number(asStr(totals?.total) ?? NaN);
  const amountCents = Number.isFinite(totalRaw) && totalRaw > 0 ? totalRaw : (PLANS[planTier as PlanTier]?.priceCents ?? 0);
  const isTest = custom.test === true;
  const billingPeriod = asObj(data.billing_period);
  const periodDate = asStr(billingPeriod?.starts_at) ? new Date(asStr(billingPeriod?.starts_at)!) : new Date();
  const period = periodDate.toISOString().slice(0, 7);

  const externalId = `paddle:${txnId}`;
  const alreadyInvoiced = await prisma.invoice.findUnique({ where: { externalId }, select: { id: true } });
  if (!alreadyInvoiced) {
    const invoiceNumber = asStr(data.invoice_number) ?? `AF-${period.replace("-", "")}-${txnId.slice(-4).toUpperCase()}`;
    const descBase = isTest ? "Suscripción de prueba (sandbox)" : (agent ? `${planLabel(planTier)} · ${agent.name}` : "Suscripción Agent Factory");
    await prisma.invoice.create({
      data: {
        userId,
        agentId,
        number: invoiceNumber,
        description: descBase,
        amountCents,
        status: "paid",
        period,
        externalId,
      },
    });
  }

  if (agentId) {
    await activateAgentIfPending(agentId, userId, planTier);
  }
}

async function dispatch(eventType: string, data: Obj) {
  if (
    eventType.startsWith("subscription.") &&
    ["subscription.created", "subscription.activated", "subscription.updated", "subscription.past_due", "subscription.canceled", "subscription.paused", "subscription.resumed", "subscription.trialing"].includes(eventType)
  ) {
    await handleSubscriptionEvent(data, eventType);
    return;
  }
  if (eventType === "transaction.completed") {
    await handleTransactionCompleted(data);
    return;
  }
  // Resto de eventos: se registran como procesados y se ignoran.
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("paddle-signature");
  if (!verifyPaddleSignature(rawBody, signature)) {
    return fail("Firma inválida", 401);
  }

  let payload: Obj;
  try {
    payload = JSON.parse(rawBody) as Obj;
  } catch {
    return fail("JSON inválido", 400);
  }

  const eventId = asStr(payload.event_id);
  const eventType = asStr(payload.event_type);
  const data = asObj(payload.data);
  if (!eventId || !eventType || !data) return fail("Evento inválido", 400);

  const seen = await prisma.paddleEvent.findUnique({ where: { id: eventId }, select: { id: true } });
  if (seen) return ok({ received: true, duplicate: true });
  await prisma.paddleEvent.create({ data: { id: eventId, type: eventType } });

  try {
    await dispatch(eventType, data);
  } catch (e) {
    console.error(`[paddle] error procesando ${eventType} (${eventId}):`, e);
    // Liberar el evento para que Paddle reintente.
    await prisma.paddleEvent.delete({ where: { id: eventId } }).catch(() => {});
    return fail("Error procesando webhook", 500);
  }

  return ok({ received: true });
}
