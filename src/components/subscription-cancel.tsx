"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function SubscriptionCancel({
  subscriptionId,
  status,
  cancelAtPeriodEnd,
}: {
  subscriptionId: string;
  status: string;
  cancelAtPeriodEnd: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "period_end" | "immediately">("");
  const [error, setError] = useState("");

  const active = status === "active" || status === "trialing" || status === "past_due";
  if (!active) return null;
  if (cancelAtPeriodEnd) {
    return <span className="text-[11px] text-amber-300">Se cancela al final del período</span>;
  }

  async function cancel(when: "period_end" | "immediately") {
    if (when === "immediately" && !window.confirm("¿Cancelar ahora? El agente se detiene inmediatamente.")) return;
    setBusy(when);
    setError("");
    try {
      const res = await fetch("/api/billing/subscription/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId, when }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? "No se pudo cancelar la suscripción");
        setBusy("");
        return;
      }
      setBusy("");
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor");
      setBusy("");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        className="btn btn-ghost px-2.5 py-1 text-xs"
        disabled={busy !== ""}
        onClick={() => cancel("period_end")}
      >
        {busy === "period_end" ? "…" : "Cancelar al vencer"}
      </button>
      <button
        className="btn btn-danger px-2.5 py-1 text-xs"
        disabled={busy !== ""}
        onClick={() => cancel("immediately")}
      >
        {busy === "immediately" ? "…" : "Cancelar ahora"}
      </button>
      {error && <span className="text-[11px] text-red-300">{error}</span>}
    </div>
  );
}
