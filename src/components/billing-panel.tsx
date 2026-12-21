import { PLANS, formatMoney } from "@/lib/catalog";
import { PaddleTestCheckout } from "@/components/paddle-test-checkout";
import { SubscriptionCancel } from "@/components/subscription-cancel";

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
  expiresAt: string | null;
}

export interface SubscriptionData {
  id: string;
  planTier: string;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  agentName: string | null;
  createdAt: string;
}

const SUB_STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: "Activa", cls: "bg-emerald-500/15 text-emerald-300" },
  trialing: { label: "En prueba", cls: "bg-sky-500/15 text-sky-300" },
  past_due: { label: "Pago vencido", cls: "bg-red-500/15 text-red-300" },
  canceled: { label: "Cancelada", cls: "bg-zinc-500/15 text-zinc-300" },
  paused: { label: "Pausada", cls: "bg-amber-500/15 text-amber-300" },
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" });
}

export function BillingPanel({
  initialCredits,
  invoices,
  ledger,
  subscriptions = [],
  sandboxTest = false,
}: {
  initialCredits: number;
  invoices: InvoiceData[];
  ledger: LedgerData[];
  subscriptions?: SubscriptionData[];
  sandboxTest?: boolean;
}) {
  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card border-emerald-500/25 bg-emerald-500/[0.04] p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-300/80">Créditos / saldo a favor</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-white">{formatMoney(initialCredits)}</p>
          <p className="mt-2 text-sm text-zinc-400">
            Se usan para cubrir tus planes mensuales por agente. Los créditos de prueba los otorga el equipo a dedo y pueden tener vencimiento.
            La recarga online y los créditos de modelo (gateway) están próximamente.
          </p>
        </section>

        <section className="card p-5">
          <h2 className="text-base font-semibold text-white">Cómo se cobra</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Suscripción mensual por agente según el plan (Lite, Pro, Power). En producción se procesa con Paddle (próximamente).
            Los tokens del modelo van aparte: 100% BYOK, pagás directo a tu proveedor con tu API key y sin comisión nuestra.
          </p>
          <div className="mt-3 rounded-lg border border-white/8 bg-black/20 p-3 text-xs leading-relaxed text-zinc-400">
            <p><span className="text-zinc-200">Lite</span> {formatMoney(1200)}/mes · PicoClaw / ZeroClaw</p>
            <p><span className="text-zinc-200">Pro</span> {formatMoney(2400)}/mes · OpenClaw</p>
            <p><span className="text-zinc-200">Power</span> {formatMoney(3900)}/mes · Hermes</p>
          </div>
        </section>
      </div>

      {sandboxTest && <PaddleTestCheckout />}

      <section className="card overflow-hidden">
        <div className="border-b border-white/5 px-5 py-4">
          <h2 className="text-base font-semibold text-white">Suscripciones</h2>
          <p className="mt-0.5 text-xs text-zinc-500">Una suscripción mensual por agente, gestionada con Paddle.</p>
        </div>
        {subscriptions.length === 0 ? (
          <p className="px-5 py-8 text-sm text-zinc-500">Todavía no hay suscripciones.</p>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-white/5 text-left text-xs text-zinc-500">
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Agente</th>
                  <th className="px-5 py-3 font-medium">Estado</th>
                  <th className="px-5 py-3 font-medium">Renueva / vence</th>
                  <th className="px-5 py-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((s) => {
                  const st = SUB_STATUS[s.status] ?? { label: s.status, cls: "bg-white/10 text-zinc-300" };
                  const plan = PLANS[s.planTier as keyof typeof PLANS];
                  return (
                    <tr key={s.id} className="border-b border-white/5 last:border-0">
                      <td className="px-5 py-3 text-zinc-200">
                        {plan ? `${plan.name} · ${formatMoney(plan.priceCents)}/mes` : s.planTier}
                      </td>
                      <td className="px-5 py-3 text-zinc-300">{s.agentName ?? "Prueba sandbox"}</td>
                      <td className="px-5 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${st.cls}`}>{st.label}</span>
                        {s.cancelAtPeriodEnd && <span className="ml-2 text-[11px] text-zinc-500">cancela al final del período</span>}
                      </td>
                      <td className="px-5 py-3 text-zinc-400">{s.currentPeriodEnd ? formatDate(s.currentPeriodEnd) : "—"}</td>
                      <td className="px-5 py-3">
                        <SubscriptionCancel
                          subscriptionId={s.id}
                          status={s.status}
                          cancelAtPeriodEnd={s.cancelAtPeriodEnd}
                          planLabel={plan ? `${plan.name} · ${formatMoney(plan.priceCents)}/mes` : s.planTier}
                          agentName={s.agentName}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-white/5 px-5 py-4">
          <h2 className="text-base font-semibold text-white">Facturas</h2>
          <p className="mt-0.5 text-xs text-zinc-500">Planes de agentes agrupados por mes.</p>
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
                    <td className="px-5 py-3 text-zinc-500">{formatDate(i.createdAt)}</td>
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
                  <p className="text-zinc-200">
                    {l.description}
                    {l.type === "grant" && (
                      <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">prueba</span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {formatDate(l.createdAt)}
                    {l.expiresAt ? ` · vence ${formatDate(l.expiresAt)}` : ""}
                  </p>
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
