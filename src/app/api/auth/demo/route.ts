import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { fail, ok, withErrors } from "@/lib/api";

/** Cuenta de invitado de solo lectura (creada por prisma/seed.ts). */
const DEMO_EMAIL = "invitado@agentfactory.dev";

export async function POST() {
  return withErrors(async () => {
    const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    if (!user || user.role !== "demo") {
      return fail("La cuenta demo no está disponible. Corré `npm run db:seed`.", 503);
    }
    await createSession(user.id);
    return ok({ id: user.id, email: user.email, name: user.name });
  });
}
