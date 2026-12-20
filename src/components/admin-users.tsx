"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/catalog";

interface AdminUser {
  id: string; email: string; name: string; company: string | null; role: string; creditsCents: number; createdAt: string;
  _count: { agents: number };
}

export function AdminUsers() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editing = users.find((u) => u.id === editingId) ?? null;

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
                    onClick={() => { setEditingId(u.id); setConfirmDelete(false); setError(""); }}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-5" onClick={closeEdit}>
          <div className="card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4">
              <p className="font-medium text-zinc-100">{editing.name}</p>
              <p className="text-xs text-zinc-500">{editing.email}</p>
              <p className="mt-1 text-xs text-zinc-400">
                Rol actual: <span className="font-semibold">{editing.role}</span> · {editing._count.agents} agente(s)
              </p>
            </div>
            {error && <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}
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
