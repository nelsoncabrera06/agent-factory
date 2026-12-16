import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { syncAgents } from "@/lib/provisioner";
import { AgentCard } from "@/components/agent-card";
import { AutoRefresh } from "@/components/auto-refresh";

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const pending = await prisma.agent.findMany({
    where: { userId: user.id, status: { in: ["queued", "provisioning"] } },
  });
  if (pending.length) await syncAgents(pending);

  const agents = await prisma.agent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const deploying = agents.some((a) => a.status === "queued" || a.status === "provisioning");

  return (
    <div className="space-y-6">
      <AutoRefresh active={deploying} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Agentes</h1>
          <p className="mt-1 text-sm text-zinc-500">{agents.length} agente{agents.length === 1 ? "" : "s"} · un harness por agente</p>
        </div>
        <Link href="/dashboard/agents/new" className="btn btn-primary">+ Nuevo agente</Link>
      </div>

      {agents.length === 0 ? (
        <div className="card flex flex-col items-center px-6 py-14 text-center">
          <p className="text-lg font-semibold text-white">Todavía no creaste ningún agente</p>
          <p className="mt-1 max-w-sm text-sm text-zinc-400">Elegí PicoClaw, ZeroClaw, OpenClaw o Hermes y desplegalo en segundos.</p>
          <Link href="/dashboard/agents/new" className="btn btn-primary mt-5">Crear agente</Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {agents.map((a) => (
            <AgentCard key={a.id} agent={a} />
          ))}
        </div>
      )}
    </div>
  );
}
