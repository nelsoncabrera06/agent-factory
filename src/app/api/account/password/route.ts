import { prisma } from "@/lib/db";
import { requireWritableUser } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const currentPassword = str(body.currentPassword, 200);
    const newPassword = str(body.newPassword, 200);
    if (!verifyPassword(currentPassword, user.passwordHash)) return fail("La contraseña actual no es correcta", 403);
    if (newPassword.length < 8) return fail("La nueva contraseña debe tener al menos 8 caracteres");
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(newPassword) } });
    return ok({ ok: true });
  });
}
