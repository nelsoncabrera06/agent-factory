import { prisma } from "@/lib/db";
import { requireUser, requireWritableUser } from "@/lib/auth";
import { fail, ok, readJson, withErrors } from "@/lib/api";

const PACKS: Record<number, number> = {
  500: 625, // $5 + 25% markup
  1000: 1250, // $10
  2000: 2500, // $20
  5000: 6250, // $50
};

export async function GET() {
  return withErrors(async () => {
    const user = await requireUser();
    const [invoices, ledger] = await Promise.all([
      prisma.invoice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
      prisma.ledgerEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    ]);
    return ok({ creditsCents: user.creditsCents, invoices, ledger });
  });
}

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const credits = Number(body.credits);
    if (!PACKS[credits]) return fail("Pack de créditos inválido");
    const charge = PACKS[credits];

    const period = new Date().toISOString().slice(0, 7);
    const [updated] = await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { creditsCents: { increment: credits } } }),
      prisma.ledgerEntry.create({
        data: { userId: user.id, type: "topup", amountCents: credits, description: `Recarga de créditos ($${credits / 100})` },
      }),
      prisma.invoice.create({
        data: {
          userId: user.id,
          number: `AF-${period.replace("-", "")}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
          description: `Recarga de créditos gateway ($${credits / 100} + 25% markup)`,
          amountCents: charge,
          status: "paid",
          period,
        },
      }),
    ]);
    return ok({ creditsCents: updated.creditsCents });
  });
}
