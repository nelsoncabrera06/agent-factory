import { prisma } from "@/lib/db";
import { HttpError, requireUser, requireWritableUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { REGIONS } from "@/lib/catalog";
import { removeLocalAgent } from "@/lib/local-docker";
import { homelabDestroyAgent } from "@/lib/homelab";
import { gcpDestroyAgent } from "@/lib/gcp-provisioner";

export async function GET() {
  return withErrors(async () => {
    const user = await requireUser();
    const [agents, invoices, subscriptions] = await Promise.all([
      prisma.agent.findMany({ where: { userId: user.id } }),
      prisma.invoice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 12 }),
      prisma.subscription.findMany({
        where: { userId: user.id, status: { in: ["active", "trialing", "past_due"] } },
        orderBy: { createdAt: "desc" },
        include: { agent: { select: { name: true } } },
      }),
    ]);
    const activeAgents = agents.filter((a) => a.status !== "stopped" && a.status !== "pending_payment");
    const monthlyCents = activeAgents.reduce((s, a) => s + a.monthlyPriceCents, 0);
    return ok({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        company: user.company,
        role: user.role,
        creditsCents: user.creditsCents,
        createdAt: user.createdAt,
      },
      stats: {
        agentsCount: agents.length,
        runningCount: agents.filter((a) => a.status === "running").length,
        monthlyCents,
        plans: [...new Set(activeAgents.map((a) => a.planTier))],
        subscriptions: subscriptions.map((s) => ({
          id: s.id,
          planTier: s.planTier,
          status: s.status,
          cancelAtPeriodEnd: s.cancelAtPeriodEnd,
          currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
          agentName: s.agent?.name ?? null,
        })),
        invoices: invoices.map((i) => ({ number: i.number, description: i.description, amountCents: i.amountCents, period: i.period, status: i.status })),
      },
    });
  });
}

export async function PATCH(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const name = str(body.name, 80);
    const company = str(body.company, 120);
    if (name && name.length < 2) return fail("Nombre inválido");
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { ...(name ? { name } : {}), company: company || null },
      select: { id: true, email: true, name: true, company: true, role: true, creditsCents: true, createdAt: true },
    });
    return ok({ user: updated });
  });
}

export async function DELETE(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const password = str(body.password, 200);
    if (!password || !verifyPassword(password, user.passwordHash)) {
      return fail("Contraseña incorrecta", 403);
    }
    const agents = await prisma.agent.findMany({ where: { userId: user.id } });
    // Primero destruir recursos reales; si alguno falla, no borramos la cuenta.
    for (const agent of agents) {
      const provider = REGIONS.find((r) => r.id === agent.region)?.provider ?? "hetzner";
      try {
        if (provider === "gcp") {
          const res = await gcpDestroyAgent(agent);
          if (!res.ok) return fail(`No se pudo destruir el agente "${agent.name}" en GCP: ${res.error ?? "error"}`, 500);
        } else if (provider === "homelab") {
          const res = await homelabDestroyAgent(agent);
          if (!res.ok) return fail(`No se pudo destruir el agente "${agent.name}" en el homelab: ${res.error ?? "error"}`, 500);
        } else if (provider === "local") {
          await removeLocalAgent(agent).catch(() => {});
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return fail(`No se pudo destruir el agente "${agent.name}": ${msg}`, 500);
      }
    }
    await prisma.user.delete({ where: { id: user.id } });
    return ok({ ok: true });
  });
}
