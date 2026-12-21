import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

/** Otorga crédito de prueba a un usuario (solo admin, a dedo, con vencimiento opcional). */
export async function POST(req: Request) {
  return withErrors(async () => {
    const me = await requireUser();
    if (!isAdminRole(me.role)) throw new HttpError(403, "Solo administradores");
    const body = await readJson(req);
    const userId = str(body.userId, 60);
    const amountCents = Number(body.amountCents);
    const note = str(body.note, 120);
    const expiresInDays = body.expiresInDays === undefined || body.expiresInDays === null || body.expiresInDays === "" ? 30 : Number(body.expiresInDays);

    if (!userId) return fail("Datos inválidos");
    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 100000) {
      return fail("Monto inválido: entre $1 y $1000");
    }
    if (!Number.isInteger(expiresInDays) || expiresInDays < 0 || expiresInDays > 365) {
      return fail("Vencimiento inválido: entre 0 (sin vencimiento) y 365 días");
    }

    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!target) return fail("Usuario no encontrado", 404);
    if (target.role === "demo") return fail("La cuenta demo es de solo lectura");

    const expiresAt = expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) : null;
    const description = `Crédito de prueba${note ? ` · ${note}` : ""}`;

    const [updated] = await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { creditsCents: { increment: amountCents } } }),
      prisma.ledgerEntry.create({
        data: { userId, type: "grant", amountCents, description, expiresAt, createdBy: me.id },
      }),
    ]);

    return ok({ userId, creditsCents: updated.creditsCents });
  });
}
