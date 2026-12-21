import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { BillingPanel, type InvoiceData, type LedgerData } from "@/components/billing-panel";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [invoices, ledger] = await Promise.all([
    prisma.invoice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.ledgerEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Facturación</h1>
        <p className="mt-1 text-sm text-zinc-500">Planes por agente, créditos y facturas. Los tokens del modelo van aparte (BYOK).</p>
      </div>
      <BillingPanel initialCredits={user.creditsCents} invoices={inv} ledger={led} />
    </div>
  );
}
