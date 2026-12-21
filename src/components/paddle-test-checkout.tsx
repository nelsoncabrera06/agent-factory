"use client";

import { useState } from "react";
import { PLANS, formatMoney, type PlanTier } from "@/lib/catalog";

const TIERS: PlanTier[] = ["lite", "pro", "power"];

/** En sandbox: crea un checkout de suscripción sin agente para probar checkout + webhook de punta a punta. */
export function PaddleTestCheckout() {
  const [busy, setBusy] = useState<PlanTier | null>(null);
  const [error, setError] = useState("");

  async function go(tier: PlanTier) {
    setError("");
    setBusy(tier);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planTier: tier, test: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error ?? "No se pudo iniciar el checkout");
        setBusy(null);
        return;
      }
      window.location.href = data.url as string;
    } catch {
      setError("No se pudo conectar con el servidor");
      setBusy(null);
    }
  }

  return (
    <section className="card border-sky-500/25 bg-sky-500/[0.04] p-5">
      <p className="text-xs font-medium uppercase tracking-wider text-sky-300/80">Prueba de checkout · Paddle sandbox</p>
      <p className="mt-1 text-sm text-zinc-400">
        Solo disponible en sandbox (se oculta en producción). Crea una suscripción de prueba sin agente para validar checkout + webhook. La factura y la suscripción aparecen abajo cuando Paddle confirma el pago.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {TIERS.map((tier) => (
          <button
            key={tier}
            className="btn btn-ghost px-3 py-1.5 text-xs"
            disabled={busy !== null}
            onClick={() => go(tier)}
          >
            {busy === tier ? "Redirigiendo…" : `Probar ${PLANS[tier].name} (${formatMoney(PLANS[tier].priceCents)}/mes)`}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
    </section>
  );
}
