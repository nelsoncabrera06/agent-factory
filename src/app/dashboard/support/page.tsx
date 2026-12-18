import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { SupportPanel, type TicketData } from "@/components/support-panel";

export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [tickets, providerRequests] = await Promise.all([
    prisma.ticket.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.providerRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const data: TicketData[] = tickets.map((t) => ({
    id: t.id,
    subject: t.subject,
    body: t.body,
    status: t.status,
    reply: t.reply,
    createdAt: t.createdAt.toISOString(),
  }));

  const reqs = providerRequests.map((r) => ({
    id: r.id,
    providerName: r.providerName,
    modelId: r.modelId,
    harness: r.harness,
    agentName: r.agentName,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Soporte humano</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Configuración de canales, skills, migraciones o lo que necesites. Te responde una persona del equipo.
        </p>
      </div>
      <SupportPanel initialTickets={data} providerRequests={reqs} userName={user.name} readOnly={user.role === "demo"} />
    </div>
  );
}
