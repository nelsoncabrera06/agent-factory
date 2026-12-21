import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { BillingPanel, type InvoiceData, type LedgerData, type SubscriptionData } from "@/components/billing-panel";
import { isAdminRole } from "@/lib/roles";
import { isPaddleSandbox } from "@/lib/paddle";
import { PaddleLoader } from "@/components/paddle-loader";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [invoices, ledger, subscriptions] = await Promise.all([
    prisma.invoice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.ledgerEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.subscription.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { agent: { select: { name: true } } },
    }),
  ]);

  const inv: InvoiceData[] = invoices.map((i) => ({
    id: i.id,
    number: i.number,
    description: i.description,
    amountCents: i.amountCents,
    status: i.status,
    period: i.period,
    createdAt: i.createdAt.toISOString(),
  }));
  const led: LedgerData[] = ledger.map((l) => ({
    id: l.id,
    type: l.type,
    amountCents: l.amountCents,
    description: l.description,
    createdAt: l.createdAt.toISOString(),
    expiresAt: l.expiresAt ? l.expiresAt.toISOString() : null,
  }));
  const subs: SubscriptionData[] = subscriptions.map((s) => ({
    id: s.id,
    planTier: s.planTier,
    status: s.status,
    currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    agentName: s.agent?.name ?? null,
    createdAt: s.createdAt.toISOString(),
  }));
  const sandboxTest = isAdminRole(user.role) && isPaddleSandbox();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Facturación</h1>
        <p className="mt-1 text-sm text-zinc-500">Planes por agente, créditos y facturas. Los tokens del modelo van aparte (BYOK).</p>
      </div>
      <PaddleLoader token={(process.env.PADDLE_CLIENT_TOKEN ?? "").trim()} sandbox={sandboxTest || isPaddleSandbox()} />
      <BillingPanel initialCredits={user.creditsCents} invoices={inv} ledger={led} subscriptions={subs} sandboxTest={sandboxTest} />
    </div>
  );
}
