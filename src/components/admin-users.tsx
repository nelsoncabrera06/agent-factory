"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/catalog";

interface AdminUser {
  id: string; email: string; name: string; company: string | null; role: string; creditsCents: number; createdAt: string;
  _count: { agents: number };
  grants: { id: string; amountCents: number; description: string; expiresAt: string | null; createdAt: string }[];
}

export function AdminUsers() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [grantAmount, setGrantAmount] = useState("12");
  const [grantNote, setGrantNote] = useState("");
  const [grantDays, setGrantDays] = useState("30");
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantMsg, setGrantMsg] = useState("");
  const editing = users.find((u) => u.id === editingId) ?? null;

  function openEdit(userId: string) {
    setEditingId(userId);
    setConfirmDelete(false);
    setError("");
    setGrantMsg("");
    setGrantAmount("12");
    setGrantNote("");
    setGrantDays("30");
  }

  async function load() {
    const res = await fetch("/api/admin/users", { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    setUsers(d.users ?? []);
  }
  useEffect(() => { void load(); }, []);

  function closeEdit() {
    setEditingId(null);
    setConfirmDelete(false);
    setError("");
  }

  async function setRole(userId: string, role: string) {
    setBusy(userId); setError("");
    try {
      const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, role }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo cambiar el rol"); return; }
      await load();
      closeEdit();
    } finally { setBusy(""); }
  }

  async function grantCredit(userId: string) {
    const amount = Number(grantAmount);
    if (!Number.isFinite(amount) || amount < 1 || amount > 1000) {
      setError("Monto inválido: entre $1 y $1000");
      return;
    }
    const days = grantDays === "" ? 30 : Number(grantDays);
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      setError("Vencimiento inválido: entre 0 (sin vencimiento) y 365 días");
      return;
    }
    setGrantBusy(true); setError(""); setGrantMsg("");
    try {
      const res = await fetch("/api/admin/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          amountCents: Math.round(amount * 100),
          note: grantNote.trim(),
          expiresInDays: days,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo otorgar el crédito"); return; }
      await load();
      setGrantMsg(`Crédito de prueba otorgado: +${formatMoney(Math.round(amount * 100))}`);
      setGrantNote("");
    } finally { setGrantBusy(false); }
  }

  async function deleteUser(userId: string) {
    setBusy(userId); setError("");
    try {
      const res = await fetch("/api/admin/users", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error ?? "No se pudo borrar el usuario"); setConfirmDelete(false); return; }
      await load();
      closeEdit();
    } finally { setBusy(""); }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Administración</h1>
        <p className="mt-1 text-sm text-zinc-500">Usuarios registrados y roles. Solo administradores ven esta página.</p>
      </div>
      {error && !editing && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/8 text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3">Usuario</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3">Agentes</th>
              <th className="px-4 py-3">Créditos</th>
              <th className="px-4 py-3">Alta</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-zinc-200">{u.name}</p>
                  <p className="text-xs text-zinc-500">{u.email}{u.company ? ` · ${u.company}` : ""}</p>
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${u.role === "admin" ? "bg-violet-500/20 text-violet-200" : u.role === "demo" ? "bg-amber-500/20 text-amber-200" : "bg-white/10 text-zinc-300"}`}>
                    {u.role === "admin" ? "admin" : u.role === "demo" ? "demo" : "user"}
                  </span>
                </td>
                <td className="px-4 py-3 text-zinc-300">{u._count.agents}</td>
                <td className="px-4 py-3 text-zinc-300">{formatMoney(u.creditsCents)}</td>
                <td className="px-4 py-3 text-xs text-zinc-500">{new Date(u.createdAt).toLocaleDateString("es-AR")}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    className="btn btn-ghost px-3 py-1.5 text-xs"
                    onClick={() => openEdit(u.id)}
                  >
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-5 backdrop-blur-sm" onClick={closeEdit}>
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#0d0f1a] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4">
              <p className="font-medium text-zinc-100">{editing.name}</p>
              <p className="text-xs text-zinc-500">{editing.email}</p>
              <p className="mt-1 text-xs text-zinc-400">
                Rol actual: <span className="font-semibold">{editing.role}</span> · {editing._count.agents} agente(s) · saldo {formatMoney(editing.creditsCents)}
              </p>
            </div>
            {error && <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}

            {editing.role !== "demo" && (
              <div className="mb-4 rounded-xl border border-white/8 bg-white/[0.02] p-3.5">
                <p className="text-sm font-semibold text-white">Crédito de prueba</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">A dedo, solo admin · queda en el ledger con vencimiento.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-zinc-400">Monto (USD)</span>
                    <input
                      className="input text-sm"
                      type="number"
                      min={1}
                      max={1000}
                      step="1"
                      value={grantAmount}
                      onChange={(e) => setGrantAmount(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-zinc-400">Vence en (días)</span>
                    <input
                      className="input text-sm"
                      type="number"
                      min={0}
                      max={365}
                      step="1"
                      value={grantDays}
                      onChange={(e) => setGrantDays(e.target.value)}
                      title="0 = sin vencimiento"
                    />
                  </label>
                </div>
                <label className="mt-2 block">
                  <span className="mb-1 block text-[11px] text-zinc-400">Motivo (opcional)</span>
                  <input
                    className="input text-sm"
                    type="text"
                    maxLength={120}
                    placeholder="ej. prueba hermano / conocido"
                    value={grantNote}
                    onChange={(e) => setGrantNote(e.target.value)}
                  />
                </label>
                <button
                  className="btn btn-primary mt-3 w-full py-2 text-sm"
                  disabled={grantBusy}
                  onClick={() => grantCredit(editing.id)}
                >
                  {grantBusy ? "…" : "Otorgar crédito de prueba"}
                </button>
                {grantMsg && <p className="mt-2 text-xs text-emerald-300">{grantMsg}</p>}
                {editing.grants.length > 0 && (
                  <div className="mt-3 border-t border-white/5 pt-2">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Últimos otorgados</p>
                    <ul className="mt-1 space-y-1">
                      {editing.grants.map((g) => (
                        <li key={g.id} className="flex items-start justify-between gap-2 text-[11px] text-zinc-400">
                          <span className="min-w-0 truncate" title={g.description}>{g.description}</span>
                          <span className="shrink-0 text-zinc-300">
                            +{formatMoney(g.amountCents)}{g.expiresAt ? ` · vence ${new Date(g.expiresAt).toLocaleDateString("es-AR")}` : " · sin vencimiento"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <button
                className="btn btn-ghost w-full py-2 text-sm"
                disabled={busy === editing.id}
                onClick={() => setRole(editing.id, editing.role === "admin" ? "user" : "admin")}
              >
                {busy === editing.id ? "…" : editing.role === "admin" ? "Quitar admin" : "Hacer admin"}
              </button>
              {editing.role !== "demo" && (
                <button
                  className="btn w-full border border-red-500/40 bg-red-500/10 py-2 text-sm text-red-300 hover:bg-red-500/20"
                  disabled={busy === editing.id}
                  onClick={() => (confirmDelete ? deleteUser(editing.id) : setConfirmDelete(true))}
                >
                  {busy === editing.id ? "…" : confirmDelete ? "¿Confirmar borrado? (click de nuevo)" : "Borrar usuario"}
                </button>
              )}
              <button className="btn btn-ghost w-full py-2 text-sm" onClick={closeEdit}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
