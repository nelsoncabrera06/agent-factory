import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function POST(req: Request) {
  return withErrors(async () => {
    const body = await readJson(req);
    const email = str(body.email, 120).toLowerCase();
    const name = str(body.name, 80);
    const password = typeof body.password === "string" ? body.password : "";
    const company = str(body.company, 80);

    if (!name) return fail("Ingresá tu nombre");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Email inválido");
    if (password.length < 8) return fail("La contraseña debe tener al menos 8 caracteres");

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return fail("Ese email ya está registrado", 409);

    const user = await prisma.user.create({
      data: {
        email,
        name,
        company: company || null,
        passwordHash: hashPassword(password),
        creditsCents: 500, // crédito de bienvenida de prueba
      },
    });
    await prisma.ledgerEntry.create({
      data: { userId: user.id, type: "topup", amountCents: 500, description: "Crédito de bienvenida" },
    });
    await createSession(user.id);
    return ok({ id: user.id, email: user.email, name: user.name }, 201);
  });
}
