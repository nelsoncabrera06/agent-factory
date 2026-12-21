import { HARNESSES, type HarnessId } from "@/lib/catalog";

const STATUS_STYLES: Record<string, { label: string; cls: string; dot: string }> = {
  running: { label: "Online", cls: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30", dot: "bg-emerald-400" },
  stopped: { label: "Detenido", cls: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30", dot: "bg-zinc-400" },
  provisioning: { label: "Desplegando", cls: "bg-amber-500/12 text-amber-300 border-amber-500/30", dot: "bg-amber-400" },
  queued: { label: "En cola", cls: "bg-amber-500/12 text-amber-300 border-amber-500/30", dot: "bg-amber-400" },
  pending_payment: { label: "Pago pendiente", cls: "bg-amber-500/12 text-amber-300 border-amber-500/30", dot: "bg-amber-400" },
  failed: { label: "Error", cls: "bg-red-500/12 text-red-300 border-red-500/30", dot: "bg-red-400" },
};

export function StatusBadge({ status, pulse = false }: { status: string; pulse?: boolean }) {
  const s = STATUS_STYLES[status] ?? STATUS_STYLES.failed;
  const animating = pulse && (status === "queued" || status === "provisioning");
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot} ${animating ? "pulse-dot" : ""}`} />
      {s.label}
    </span>
  );
}

export function HarnessPill({ harness }: { harness: string }) {
  const h = HARNESSES[harness as HarnessId];
  if (!h) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${h.accent}`}>
      {h.name}
      <span className="opacity-60">· {h.language}</span>
    </span>
  );
}
