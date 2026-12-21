"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type When = "period_end" | "immediately";

export function SubscriptionCancel({
  subscriptionId,
  status,
  cancelAtPeriodEnd,
  planLabel,
  agentName,
}: {
  subscriptionId: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  planLabel?: string;
  agentName?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<When | null>(null);
  const [busy, setBusy] = useState<When | "">("");
  const [error, setError] = useState("");

  const active = status === "active" || status === "trialing" || status === "past_due";
  if (!active) return null;

  function openModal() {
    setOpen(true);
    setConfirm(null);
    setError("");
    setBusy("");
  }

  function closeModal() {
    if (busy) return;
    setOpen(false);
    setConfirm(null);
    setError("");
  }

  async function cancel(when: When) {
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
      setOpen(false);
      setConfirm(null);
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor");
      setBusy("");
    }
  }

  return (
    <>
      <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={openModal}>
        Editar
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-5 backdrop-blur-sm" onClick={closeModal}>
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0d0f1a] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4">
              <p className="font-medium text-zinc-100">Editar suscripción</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {planLabel ?? "Suscripción"} · {agentName ?? "Prueba sandbox"}
              </p>
            </div>

            {cancelAtPeriodEnd && !confirm && (
              <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Esta suscripción ya está programada para cancelarse al final del período actual.
              </div>
            )}
            {error && <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}

            {confirm ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-200">
                  {confirm === "period_end"
                    ? "La suscripción sigue activa hasta el final del período actual y no se renueva. ¿Confirmás la cancelación?"
                    : "Se cancela ahora mismo y el agente (si tiene uno) se detiene inmediatamente. ¿Confirmás?"}
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-danger flex-1 py-2 text-sm"
                    disabled={busy !== ""}
                    onClick={() => cancel(confirm)}
                  >
                    {busy === confirm ? "Cancelando…" : "Sí, confirmar cancelación"}
                  </button>
                  <button
                    className="btn btn-ghost flex-1 py-2 text-sm"
                    disabled={busy !== ""}
                    onClick={() => { setConfirm(null); setError(""); }}
                  >
                    Volver
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {!cancelAtPeriodEnd && (
                  <>
                    <button
                      className="btn btn-ghost w-full py-2 text-sm"
                      onClick={() => { setConfirm("period_end"); setError(""); }}
                    >
                      Cancelar al vencer
                    </button>
                    <button
                      className="btn w-full border border-red-500/40 bg-red-500/10 py-2 text-sm text-red-300 hover:bg-red-500/20"
                      onClick={() => { setConfirm("immediately"); setError(""); }}
                    >
                      Cancelar ahora
                    </button>
                  </>
                )}
                <button className="btn btn-ghost w-full py-2 text-sm" onClick={closeModal}>
                  Cerrar
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
