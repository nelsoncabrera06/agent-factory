"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/catalog";

export interface InvoiceData {
  id: string;
  number: string;
  description: string;
  amountCents: number;
  status: string;
  period: string;
  createdAt: string;
}

export interface LedgerData {
  id: string;
  type: string;
  amountCents: number;
  description: string;
  createdAt: string;
}

const PACKS = [
  { credits: 500, label: "$5 de créditos", price: 625 },
  { credits: 1000, label: "$10 de créditos", price: 1250 },
  { credits: 2000, label: "$20 de créditos", price: 2500 },
  { credits: 5000, label: "$50 de créditos", price: 6250 },
];

export function BillingPanel({ initialCredits, invoices, ledger, readOnly = false }: { initialCredits: number; invoices: InvoiceData[]; ledger: LedgerData[]; readOnly?: boolean }) {
  const router = useRouter();
  const [credits, setCredits] = useState(initialCredits);
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  async function topup(pack: number) {
    if (readOnly) return;
    setMessage("");
    setBusy(pack);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credits: pack }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "No se pudo procesar la recarga");
        return;
      }
      setCredits(data.creditsCents);
      setMessage(`Listo: se acreditaron ${formatMoney(pack)} en tu saldo (pago simulado en modo demo).`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="card border-emerald-500/25 bg-emerald-500/[0.04] p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-300/80">Créditos del gateway <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold normal-case text-amber-300">simulado · próximamente</span></p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-white">{formatMoney(credits)}</p>
          <p className="mt-2 text-sm text-zinc-400">
            Todavía no se pueden usar para desplegar agentes: el gateway de inferencia está en desarrollo. En la demo el saldo es simulado
            (el registro regala $5 y las recargas son de mentira). Cuando esté listo, el consumo se va a descontar con 25% de markup y corte en $0.
          </p>
          <div className="mt-3 rounded-lg border border-white/8 bg-black/20 p-3 font-mono text-[11px] leading-relaxed text-zinc-400">
            OPENAI_BASE_URL=https://gateway.agentfactory.dev/v1<br />
            OPENAI_API_KEY=af_live_&lt;virtual-key-por-agente&gt;
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-base font-semibold text-white">Recargar créditos</h2>
          <p className="mt-1 text-sm text-zinc-500">{readOnly ? "En modo demo las recargas están deshabilitadas." : "Pago simulado en modo demo · en producción va Stripe / Mercado Pago / Lemon Squeezy."}</p>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {PACKS.map((p) => (
              <button
                key={p.credits}
                onClick={() => topup(p.credits)}
                disabled={busy !== null || readOnly}
                title={readOnly ? "Modo demo: solo lectura" : undefined}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.025] px-4 py-3 text-left transition hover:border-emerald-400/40 hover:bg-emerald-500/[0.07] disabled:opacity-50"
              >
                <span className="text-sm font-medium text-white">{p.label}</span>
                <span className="text-sm text-zinc-400">
                  {busy === p.credits ? "Procesando…" : `Pagás ${formatMoney(p.price)}`}
                </span>
              </button>
            ))}
          </div>
          {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-white/5 px-5 py-4">
          <h2 className="text-base font-semibold text-white">Facturas</h2>
          <p className="mt-0.5 text-xs text-zinc-500">Planes de agentes y recargas agrupados por mes.</p>
        </div>
        {invoices.length === 0 ? (
          <p className="px-5 py-8 text-sm text-zinc-500">Todavía no hay facturas.</p>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-white/5 text-left text-xs text-zinc-500">
                  <th className="px-5 py-3 font-medium">Número</th>
                  <th className="px-5 py-3 font-medium">Descripción</th>
                  <th className="px-5 py-3 font-medium">Fecha</th>
                  <th className="px-5 py-3 text-right font-medium">Monto</th>
                  <th className="px-5 py-3 text-right font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="border-b border-white/5 last:border-0">
                    <td className="px-5 py-3 font-mono text-xs text-zinc-400">{i.number}</td>
                    <td className="px-5 py-3 text-zinc-200">{i.description}</td>
                    <td className="px-5 py-3 text-zinc-500">{new Date(i.createdAt).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" })}</td>
                    <td className="px-5 py-3 text-right font-medium text-white">{formatMoney(i.amountCents)}</td>
                    <td className="px-5 py-3 text-right">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${i.status === "paid" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                        {i.status === "paid" ? "Pagada" : i.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-white/5 px-5 py-4">
          <h2 className="text-base font-semibold text-white">Movimientos de créditos</h2>
        </div>
        {ledger.length === 0 ? (
          <p className="px-5 py-8 text-sm text-zinc-500">Sin movimientos.</p>
        ) : (
          <ul>
            {ledger.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-4 border-b border-white/5 px-5 py-3 text-sm last:border-0">
                <div>
                  <p className="text-zinc-200">{l.description}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">{new Date(l.createdAt).toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                </div>
                <span className={`font-medium ${l.amountCents >= 0 ? "text-emerald-300" : "text-zinc-400"}`}>
                  {l.amountCents >= 0 ? "+" : ""}{formatMoney(l.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
