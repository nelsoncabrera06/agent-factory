import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function POST(req: Request) {
  return withErrors(async () => {
    const body = await readJson(req);
    const email = str(body.email, 120).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password) return fail("Completá email y contraseña");

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return fail("Credenciales inválidas", 401);
    }
    await createSession(user.id);
    return ok({ id: user.id, email: user.email, name: user.name });
  });
}
