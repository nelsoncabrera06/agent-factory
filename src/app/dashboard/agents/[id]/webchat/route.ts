import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { approvePendingOpenClawDevices } from "@/lib/openclaw-devices";

export const dynamic = "force-dynamic";

/**
 * URL estable de webchat del agente: /dashboard/agents/<id>/webchat.
 * Redirige al túnel/URL actual que reporta el provisioner (Cloudflare, homelab, GCP).
 * Si el agente migra de máquina y cambia la URL del túnel, el cliente sigue usando la misma URL.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", process.env.APP_URL || "http://localhost:3000"));
  }
  const { id } = await ctx.params;
  const agent = await prisma.agent.findUnique({ where: { id } });
  if (!agent || agent.userId !== user.id) {
    return NextResponse.json({ error: "Agente no encontrado" }, { status: 404 });
  }
  if (!agent.webUrl) {
    return NextResponse.json(
      { error: "El agente todavía no tiene URL de webchat activa (¿está detenido o desplegándose?)" },
      { status: 404 }
    );
  }
  // OpenClaw pide aprobar cada navegador nuevo desde la VPS. El cliente no tiene acceso
  // a la VPS: aprobamos automáticamente la request pendiente más reciente desde el backend.
  if (agent.harness === "openclaw" && agent.status === "running") {
    await approvePendingOpenClawDevices(agent).catch(() => {});
  }
  return NextResponse.redirect(agent.webUrl);
}
