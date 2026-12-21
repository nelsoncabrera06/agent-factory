import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { REGIONS } from "@/lib/catalog";
import { enqueueJob, isWorkerMode } from "@/lib/jobs";
import { homelabDestroyAgent } from "@/lib/homelab";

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
        ledger: {
          where: { type: "grant" },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, amountCents: true, description: true, expiresAt: true, createdAt: true },
        },
      },
    });
    return ok({
      users: users.map(({ ledger, ...u }) => ({ ...u, grants: ledger })),
    });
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

export async function DELETE(req: Request) {
  return withErrors(async () => {
    const me = await requireUser();
    if (!isAdminRole(me.role)) throw new HttpError(403, "Solo administradores");
    const body = await readJson(req);
    const userId = str(body.userId, 60);
    if (!userId) return fail("Datos inválidos");
    if (userId === me.id) return fail("No podés borrar tu propia cuenta desde acá");
    const target = await prisma.user.findUnique({ where: { id: userId }, include: { agents: true } });
    if (!target) return fail("Usuario no encontrado", 404);
    if (target.role === "demo") return fail("La cuenta demo no se puede borrar");

    // Destruir los agentes reales del usuario antes de borrar la cuenta.
    for (const agent of target.agents) {
      const provider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
      if (provider === "homelab") {
        if (isWorkerMode()) {
          await enqueueJob("destroy", agent.id, { agent });
        } else {
          await homelabDestroyAgent(agent).catch(() => {});
        }
      }
    }
    await prisma.user.delete({ where: { id: target.id } });
    return ok({ ok: true });
  });
}
