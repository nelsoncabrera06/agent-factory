import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function GET() {
  return withErrors(async () => {
    const me = await requireUser();
    if (!isAdminRole(me.role)) throw new HttpError(403, "Solo administradores");
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        email: true,
        name: true,
        company: true,
        role: true,
        creditsCents: true,
        createdAt: true,
        _count: { select: { agents: true } },
      },
    });
    return ok({ users });
  });
}

export async function POST(req: Request) {
  return withErrors(async () => {
    const me = await requireUser();
    if (!isAdminRole(me.role)) throw new HttpError(403, "Solo administradores");
    const body = await readJson(req);
    const userId = str(body.userId, 60);
    const role = str(body.role, 20);
    if (!userId || (role !== "admin" && role !== "user")) return fail("Datos inválidos");
    if (userId === me.id && role !== "admin") return fail("No podés quitarte el rol admin a vos mismo");
    const updated = await prisma.user.update({ where: { id: userId }, data: { role }, select: { id: true, email: true, role: true } });
    return ok({ user: updated });
  });
}
