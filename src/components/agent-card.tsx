import Link from "next/link";
import { HARNESSES, PROVIDERS, REGIONS, formatMoney, type HarnessId } from "@/lib/catalog";
import { HarnessPill, StatusBadge } from "./status-badge";

export interface AgentCardData {
  id: string;
  name: string;
  harness: string;
  status: string;
  modelProvider: string;
  modelId: string;
  region: string;
  monthlyPriceCents: number;
  createdAt: Date | string;
  notes?: string | null;
}

export function AgentCard({ agent }: { agent: AgentCardData }) {
  const h = HARNESSES[agent.harness as HarnessId];
  const provider = PROVIDERS[agent.modelProvider];
  const region = REGIONS.find((r) => r.id === agent.region);
  const pending = agent.status === "queued" || agent.status === "provisioning";

  return (
    <Link
      href={`/dashboard/agents/${agent.id}`}
      className="card block p-5 transition hover:border-violet-500/40 hover:bg-white/[0.045]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold text-white">{agent.name}</h3>
            <StatusBadge status={agent.status} pulse />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <HarnessPill harness={agent.harness} />
            <span className="rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-0.5 text-xs text-zinc-400">
              {provider?.name ?? agent.modelProvider} · <span className="font-mono text-[11px]">{agent.modelId}</span>
            </span>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-white">{formatMoney(agent.monthlyPriceCents)}<span className="text-xs font-normal text-zinc-500">/mes</span></p>
          <p className="mt-0.5 text-xs text-zinc-500">{region?.label ?? agent.region}</p>
        </div>
      </div>
      {agent.notes && <p className="mt-3 line-clamp-1 text-sm text-zinc-500">{agent.notes}</p>}
      <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3 text-xs text-zinc-500">
        <span>{pending ? "Desplegando… entrá para ver el progreso en vivo" : `${h?.vcpu ?? 1} vCPU · ${h?.memoryMb ?? 512} MB · ${h?.diskGb ?? 10} GB`}</span>
        <span className="font-medium text-violet-300">Administrar →</span>
      </div>
    </Link>
  );
}
