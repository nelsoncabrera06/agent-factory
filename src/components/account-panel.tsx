"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PLANS, formatMoney } from "@/lib/catalog";

interface AccountData {
  user: { id: string; email: string; name: string; company: string | null; role: string; creditsCents: number; createdAt: string };
  stats: {
    agentsCount: number;
    runningCount: number;
    monthlyCents: number;
    plans: string[];
    subscriptions: { id: string; planTier: string; status: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null; agentName: string | null }[];
    invoices: { number: string; description: string; amountCents: number; period: string; status: string }[];
  };
}

export function AccountPanel({ readOnly = false }: { readOnly?: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<AccountData | null>(null);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPass, setChangingPass] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function load() {
    const res = await fetch("/api/account", { cache: "no-store" });
    if (!res.ok) return;
    const d = (await res.json()) as AccountData;
    setData(d);
    setName(d.user.name);
    setCompany(d.user.company ?? "");
  }
  useEffect(() => { void load(); }, []);

  async function saveProfile() {
    if (readOnly) return;
    setSaving(true); setMsg(""); setError("");
    try {
      const res = await fetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, company }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo guardar"); return; }
      setMsg("Datos actualizados."); await load(); router.refresh();
    } finally { setSaving(false); }
  }

  async function changePassword() {
    if (readOnly) return;
    setChangingPass(true); setMsg(""); setError("");
    try {
      const res = await fetch("/api/account/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword, newPassword }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo cambiar la contraseña"); return; }
      setMsg("Contraseña actualizada."); setCurrentPassword(""); setNewPassword("");
    } finally { setChangingPass(false); }
  }

  async function deleteAccount() {
    if (readOnly) return;
    if (!window.confirm("¿Borrar tu cuenta y TODOS tus agentes/recursos? No se puede deshacer.")) return;
    setDeleting(true); setMsg(""); setError("");
    try {
      const res = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: deletePassword }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo borrar la cuenta"); return; }
      router.push("/"); router.refresh();
    } finally { setDeleting(false); }
  }

  if (!data) return <p className="text-sm text-zinc-500">Cargando cuenta…</p>;
  const u = data.user;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Mi cuenta</h1>
        <p className="mt-1 text-sm text-zinc-500">Tus datos, seguridad y plan.</p>
      </div>

      {msg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">{msg}</div>}
      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-500">Cuenta</p>
            <p className="mt-1 text-lg font-semibold text-white">{u.email}</p>
            <p className="text-xs text-zinc-500">Miembro desde {new Date(u.createdAt).toLocaleDateString("es-AR")}</p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${u.role === "admin" ? "bg-violet-500/20 text-violet-200" : u.role === "demo" ? "bg-amber-500/20 text-amber-200" : "bg-white/10 text-zinc-300"}`}>
            {u.role === "admin" ? "Administrador" : u.role === "demo" ? "Modo demo (solo lectura)" : "Usuario"}
          </span>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-white/8 bg-white/[0.02] p-4">
            <p className="text-xs text-zinc-500">Créditos / saldo a favor</p>
            <p className="mt-1 text-xl font-semibold text-white">{formatMoney(u.creditsCents)}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-white/[0.02] p-4">
            <p className="text-xs text-zinc-500">Plan / suscripción</p>
            {data.stats.subscriptions.length > 0 ? (
              (() => {
                const subs = data.stats.subscriptions;
                const total = subs.reduce((sum, s) => sum + (PLANS[s.planTier as keyof typeof PLANS]?.priceCents ?? 0), 0);
                const names = subs.map((s) => PLANS[s.planTier as keyof typeof PLANS]?.name ?? s.planTier).join(", ");
                const label = subs.some((s) => s.status === "past_due")
                  ? "Pago vencido"
                  : subs.some((s) => s.status === "trialing")
                    ? "En prueba"
                    : "Activa";
                const next = subs.find((s) => s.currentPeriodEnd)?.currentPeriodEnd;
                return (
                  <>
                    <p className="mt-1 text-xl font-semibold text-white">{names}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {formatMoney(total)}/mes · {label}
                      {next ? ` · ${subs.some((s) => s.cancelAtPeriodEnd) ? "cancela" : "renueva"} ${new Date(next).toLocaleDateString("es-AR")}` : ""}
                    </p>
                  </>
                );
              })()
            ) : (
              <>
                <p className="mt-1 text-xl font-semibold text-white">Sin plan activo</p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {formatMoney(data.stats.monthlyCents)}/mes · {data.stats.runningCount}/{data.stats.agentsCount} agentes online
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      {readOnly && (
        <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-200">
          Modo demo: los datos de esta cuenta son de ejemplo y no se pueden modificar.
        </div>
      )}

      <section className="card p-5">
        <h2 className="text-base font-semibold text-white">Datos personales</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Nombre</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} disabled={readOnly} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Empresa</label>
            <input className="input" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={120} disabled={readOnly} />
          </div>
        </div>
        <button className="btn btn-primary mt-4" onClick={saveProfile} disabled={saving || readOnly}>{saving ? "Guardando…" : "Guardar cambios"}</button>
      </section>

      <section className="card p-5">
        <h2 className="text-base font-semibold text-white">Cambiar contraseña</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Contraseña actual</label>
            <input className="input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Nueva contraseña (mín. 8)</label>
            <input className="input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </div>
        </div>
        <button className="btn btn-primary mt-4" onClick={changePassword} disabled={changingPass || readOnly || !currentPassword || newPassword.length < 8}>
          {changingPass ? "Cambiando…" : "Cambiar contraseña"}
        </button>
      </section>

      {data.stats.invoices.length > 0 && (
        <section className="card p-5">
          <h2 className="text-base font-semibold text-white">Últimas facturas</h2>
          <div className="mt-3 divide-y divide-white/5 text-sm">
            {data.stats.invoices.slice(0, 5).map((inv) => (
              <div key={inv.number} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-zinc-300">{inv.description}</p>
                  <p className="font-mono text-[11px] text-zinc-500">{inv.number} · {inv.period}</p>
                </div>
                <span className="shrink-0 text-zinc-200">{formatMoney(inv.amountCents)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card border-red-500/25 p-5">
        <h2 className="text-base font-semibold text-red-200">Zona peligrosa</h2>
        <p className="mt-1 text-xs text-zinc-500">Borra tu cuenta, tus agentes, contenedores/VMs y datos asociados. Requiere tu contraseña.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="input max-w-xs" type="password" placeholder="Tu contraseña" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
          <button className="btn btn-danger" onClick={deleteAccount} disabled={deleting || readOnly || !deletePassword}>
            {deleting ? "Borrando…" : "Borrar mi cuenta"}
          </button>
        </div>
      </section>
    </div>
  );
}
