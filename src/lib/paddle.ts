import "server-only";
import crypto from "crypto";
import { PLANS, type PlanTier } from "./catalog";

export class PaddleError extends Error {}

export interface PaddleConfig {
  apiKey: string;
  apiUrl: string;
  webhookSecret: string;
  sandbox: boolean;
  prices: Record<PlanTier, string>;
}

/**
 * Config desde env. Acepta los nombres que ya usa el proyecto
 * (PADDLE_SANDBOX_API_KEY / PADDLE_NOTIFICATION_SECRET) y los genéricos.
 */
export function getPaddleConfig(): PaddleConfig {
  const apiKey = (process.env.PADDLE_API_KEY || process.env.PADDLE_SANDBOX_API_KEY || "").trim();
  const envFlag = (process.env.PADDLE_ENV || "").trim().toLowerCase();
  const sandbox = envFlag ? envFlag === "sandbox" : apiKey.includes("_sdbx_") || (!apiKey && !!process.env.PADDLE_SANDBOX_API_KEY);
  return {
    apiKey,
    apiUrl: sandbox ? "https://sandbox-api.paddle.com" : "https://api.paddle.com",
    webhookSecret: (process.env.PADDLE_WEBHOOK_SECRET || process.env.PADDLE_NOTIFICATION_SECRET || "").trim(),
    sandbox,
    prices: {
      lite: (process.env.PADDLE_PRICE_LITE || "").trim(),
      pro: (process.env.PADDLE_PRICE_PRO || "").trim(),
      power: (process.env.PADDLE_PRICE_POWER || "").trim(),
    },
  };
}

export function isPaddleConfigured(): boolean {
  return getPaddleConfig().apiKey.length > 0;
}

export function isPaddleSandbox(): boolean {
  return getPaddleConfig().sandbox;
}

export function priceIdForTier(tier: PlanTier): string {
  return getPaddleConfig().prices[tier] ?? "";
}

export function tierForPriceId(priceId: string | null | undefined): PlanTier | null {
  if (!priceId) return null;
  const { prices } = getPaddleConfig();
  for (const tier of Object.keys(prices) as PlanTier[]) {
    if (prices[tier] && prices[tier] === priceId) return tier;
  }
  return null;
}

/**
 * Crea una transacción de suscripción en Paddle y devuelve la URL de checkout hosted.
 * El `custom_data` viaja por webhook (transaction.completed / subscription.*) para saber a quién y a qué agente acreditar.
 */
async function paddleHeaders(cfg: PaddleConfig, json = false): Promise<Record<string, string>> {
  return {
    Authorization: `Bearer ${cfg.apiKey}`,
    "Paddle-Version": "1",
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

export async function createPaddleCheckout(opts: {
  planTier: PlanTier;
  userId: string;
  agentId?: string;
  test?: boolean;
}): Promise<{ transactionId: string; url: string }> {
  const cfg = getPaddleConfig();
  if (!cfg.apiKey) throw new PaddleError("Paddle no está configurado");
  if (!PLANS[opts.planTier]) throw new PaddleError("Plan inválido");
  const priceId = cfg.prices[opts.planTier];
  if (!priceId) throw new PaddleError(`Falta el price ID de Paddle para el plan ${opts.planTier}`);

  const customData: Record<string, string | boolean> = {
    userId: opts.userId,
    planTier: opts.planTier,
  };
  if (opts.agentId) customData.agentId = opts.agentId;
  if (opts.test) customData.test = true;

  // El email del pagador lo pide Paddle en su checkout (puede ser distinto al de la cuenta).
  const res = await fetch(`${cfg.apiUrl}/transactions`, {
    method: "POST",
    headers: await paddleHeaders(cfg, true),
    body: JSON.stringify({
      items: [{ price_id: priceId, quantity: 1 }],
      custom_data: customData,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { id?: string; checkout?: { url?: string } };
    error?: { detail?: string; code?: string };
  };
  if (!res.ok) {
    throw new PaddleError(json.error?.detail || `Paddle respondió ${res.status}`);
  }
  const id = json.data?.id;
  const url = json.data?.checkout?.url;
  if (!id || !url) throw new PaddleError("Paddle no devolvió la URL de checkout");
  return { transactionId: id, url };
}

/** Verifica el header Paddle-Signature: `ts=<unix>;h1=<hmac_sha256_hex>` sobre `${ts}:${rawBody}`. */
export function verifyPaddleSignature(rawBody: string, header: string | null, secret = getPaddleConfig().webhookSecret): boolean {
  if (!header || !secret) return false;
  let ts = "";
  const signatures: string[] = [];
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "ts") ts = value;
    else if (key === "h1") signatures.push(value);
  }
  if (!ts || signatures.length === 0) return false;
  // Tolerancia de 10 minutos contra replay.
  const tsSeconds = Number(ts);
  if (!Number.isFinite(tsSeconds) || Math.abs(Date.now() / 1000 - tsSeconds) > 600) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  return signatures.some((sig) => {
    const b = Buffer.from(sig);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

/** Cancela una suscripción en Paddle (al final del período o inmediatamente). */
export async function cancelPaddleSubscription(
  subscriptionId: string,
  when: "period_end" | "immediately" = "period_end"
): Promise<{ id: string; status?: string; current_billing_period?: { ends_at?: string }; scheduled_change?: { action?: string } | null }> {
  const cfg = getPaddleConfig();
  if (!cfg.apiKey) throw new PaddleError("Paddle no está configurado");
  const res = await fetch(`${cfg.apiUrl}/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    method: "POST",
    headers: await paddleHeaders(cfg, true),
    body: JSON.stringify({ effective_from: when === "immediately" ? "immediately" : "next_billing_period" }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { id: string; status?: string; current_billing_period?: { ends_at?: string }; scheduled_change?: { action?: string } | null };
    error?: { detail?: string };
  };
  if (!res.ok || !json.data) throw new PaddleError(json.error?.detail || `Paddle respondió ${res.status}`);
  return json.data;
}

/** ¿El usuario tiene una suscripción activa (o en prueba) para este agente? */
export async function hasActiveSubscriptionForAgent(agentId: string, userId: string): Promise<boolean> {
  const { prisma } = await import("./db");
  const now = new Date();
  const sub = await prisma.subscription.findFirst({
    where: {
      agentId,
      userId,
      status: { in: ["active", "trialing"] },
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
    },
    select: { id: true },
  });
  return !!sub;
}
