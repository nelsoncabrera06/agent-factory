import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { syncAgents } from "@/lib/provisioner";
import { formatMoney } from "@/lib/catalog";
import { AgentCard } from "@/components/agent-card";
import { AutoRefresh } from "@/components/auto-refresh";
import { AgentIcon } from "@/components/icons";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const pendingAgents = await prisma.agent.findMany({
    where: { userId: user.id, status: { in: ["queued", "provisioning"] } },
  });
  if (pendingAgents.length) await syncAgents(pendingAgents);

  const [agents, invoices, events] = await Promise.all([
    prisma.agent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.invoice.findMany({ where: { userId: user.id } }),
    prisma.agentEvent.findMany({
      where: { agent: { userId: user.id } },
      orderBy: { createdAt: "desc" },
      take: 6,
      include: { agent: { select: { name: true, id: true } } },
    }),
  ]);

  const running = agents.filter((a) => a.status === "running").length;
  const deploying = agents.filter((a) => a.status === "queued" || a.status === "provisioning").length;
  const monthly = agents.filter((a) => a.status !== "stopped").reduce((sum, a) => sum + a.monthlyPriceCents, 0);
  const period = new Date().toISOString().slice(0, 7);
  const spentThisMonth = invoices.filter((i) => i.status === "paid" && i.period === period).reduce((s, i) => s + i.amountCents, 0);

  return (
    <div className="space-y-7">
      <AutoRefresh active={deploying > 0} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-500">Hola, {user.name.split(" ")[0]}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">Resumen</h1>
        </div>
        <Link href="/dashboard/agents/new" className="btn btn-primary">+ Nuevo agente</Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Agentes online" value={`${running}`} sub={deploying ? `${deploying} desplegando…` : `de ${agents.length} en total`} accent="emerald" />
        <Stat label="Gasto mensual (infra)" value={formatMoney(monthly)} sub="planes activos" accent="violet" />
        <Stat label="Facturado este mes" value={formatMoney(spentThisMonth)} sub="planes + recargas" accent="sky" />
        <Stat label="Créditos gateway" value={formatMoney(user.creditsCents)} sub="para modelos sin API key" accent="amber" />
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Tus agentes</h2>
          {agents.length > 0 && (
            <Link href="/dashboard/agents" className="text-sm text-violet-300 hover:text-violet-200">Ver todos →</Link>
          )}
        </div>
        {agents.length === 0 ? (
          <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><AgentIcon className="h-6 w-6" /></div>
            <h3 className="mt-4 text-lg font-semibold text-white">Todavía no tenés agentes</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-400">
              Elegí un harness, conectá tu modelo y mirá cómo se despliega en tiempo real. Tarda unos segundos.
            </p>
            <Link href="/dashboard/agents/new" className="btn btn-primary mt-6">Crear mi primer agente</Link>
          </div>
        ) : (
          <div className="grid gap-4">
            {agents.slice(0, 3).map((a) => (
              <AgentCard key={a.id} agent={a} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="card p-5">
          <h2 className="text-base font-semibold text-white">Actividad reciente</h2>
          {events.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-500">Sin actividad todavía.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {events.map((e) => (
                <li key={e.id} className="flex gap-3 text-sm">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${e.level === "success" ? "bg-emerald-400" : e.level === "warn" ? "bg-amber-400" : e.level === "error" ? "bg-red-400" : "bg-zinc-500"}`} />
                  <div className="min-w-0">
                    <p className="text-zinc-300">{e.message}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      <Link href={`/dashboard/agents/${e.agent.id}`} className="hover:text-violet-300">{e.agent.name}</Link>
                      {" · "}
                      {new Date(e.createdAt).toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-4">
          <div className="card p-5">
            <h2 className="text-base font-semibold text-white">Atajos</h2>
            <div className="mt-3 grid gap-2">
              <Link href="/dashboard/agents/new" className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3.5 py-2.5 text-sm text-zinc-300 transition hover:border-violet-500/40 hover:text-white">
                Desplegar un agente nuevo <span>→</span>
              </Link>
              <Link href="/dashboard/billing" className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3.5 py-2.5 text-sm text-zinc-300 transition hover:border-violet-500/40 hover:text-white">
                Recargar créditos del gateway <span>→</span>
              </Link>
              <Link href="/dashboard/support" className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3.5 py-2.5 text-sm text-zinc-300 transition hover:border-violet-500/40 hover:text-white">
                Abrir un ticket de soporte <span>→</span>
              </Link>
            </div>
          </div>
          <div className="card border-violet-500/20 bg-violet-500/[0.05] p-5">
            <p className="text-sm font-semibold text-violet-200">¿Necesitás un equipo de agentes?</p>
            <p className="mt-1 text-sm text-zinc-400">
              Para empresas: varios agentes, gasto consolidado y una sola factura. Escribinos y lo armamos a medida.
            </p>
            <a href="mailto:hola@agentfactory.dev" className="btn btn-ghost mt-3 w-full text-xs">Hablar con ventas</a>
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub: string; accent: "emerald" | "violet" | "sky" | "amber" }) {
  const dot = {
    emerald: "bg-emerald-400",
    violet: "bg-violet-400",
    sky: "bg-sky-400",
    amber: "bg-amber-400",
  }[accent];
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        {label}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-white">{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{sub}</p>
    </div>
  );
}
