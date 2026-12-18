"use client";

import { useState } from "react";

export interface TicketData {
  id: string;
  subject: string;
  body: string;
  status: string;
  reply: string | null;
  createdAt: string;
}

export interface ProviderRequestData {
  id: string;
  providerName: string;
  modelId: string | null;
  harness: string | null;
  agentName: string | null;
  status: string;
  createdAt: string;
}

export function SupportPanel({
  initialTickets,
  providerRequests,
  userName,
  readOnly = false,
}: {
  initialTickets: TicketData[];
  providerRequests: ProviderRequestData[];
  userName: string;
  readOnly?: boolean;
}) {
  const [tickets, setTickets] = useState(initialTickets);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setError("");
    setOkMsg("");
    setBusy(true);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo crear el ticket");
        return;
      }
      const t = data.ticket;
      setTickets((prev) => [
        { id: t.id, subject: t.subject, body: t.body, status: t.status, reply: t.reply, createdAt: t.createdAt },
        ...prev,
      ]);
      setSubject("");
      setBody("");
      setOkMsg("Ticket recibido. Un humano lo revisa y te responde por acá o por email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
      <section className="card h-fit p-5">
        <h2 className="text-base font-semibold text-white">Abrir un ticket</h2>
        {readOnly && <p className="mt-1 text-sm text-zinc-500">En modo demo no se pueden crear tickets.</p>}
        <form onSubmit={submit} className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Asunto</label>
            <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="ej: Conectar mi agente a un grupo de WhatsApp" maxLength={120} required />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Contanos qué necesitás</label>
            <textarea className="input min-h-[120px]" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Describí el problema o lo que querés configurar. Si es sobre un agente, decinos cuál." maxLength={2000} required />
          </div>
          {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
          {okMsg && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">{okMsg}</p>}
          <button className="btn btn-primary w-full" disabled={busy || readOnly} title={readOnly ? "Modo demo: solo lectura" : undefined}>{busy ? "Enviando…" : "Enviar ticket"}</button>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            El plan incluye soporte para incidencias y configuración de canales. Desarrollos a medida (skills custom, integraciones) se cotizan aparte.
          </p>
        </form>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Tus tickets</h2>
          <span className="text-xs text-zinc-500">{tickets.length} en total</span>
        </div>
        {tickets.length === 0 ? (
          <div className="card p-8 text-center text-sm text-zinc-500">No tenés tickets abiertos. Todo bajo control.</div>
        ) : (
          tickets.map((t) => (
            <article key={t.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">{t.subject}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${t.status === "resolved" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                  {t.status === "resolved" ? "Resuelto" : "Abierto"}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm text-zinc-400">{t.body}</p>
              <p className="mt-2 text-[11px] text-zinc-600">
                {new Date(t.createdAt).toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </p>
              {t.reply && (
                <div className="mt-3 rounded-xl border border-violet-500/20 bg-violet-500/[0.06] p-3.5">
                  <p className="text-xs font-semibold text-violet-300">Equipo de Agent Factory</p>
                  <p className="mt-1 text-sm text-zinc-300">{t.reply}</p>
                </div>
              )}
              {t.status !== "resolved" && (
                <p className="mt-3 text-xs text-zinc-500">
                  Ticket recibido, {userName.split(" ")[0]}. Un humano del equipo te responde a la brevedad (en demo, el tiempo de respuesta es simulado).
                </p>
              )}
            </article>
          ))
        )}
      </section>

      {providerRequests.length > 0 && (
        <section className="space-y-4 lg:col-start-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Proveedores que pediste sumar</h2>
            <span className="text-xs text-zinc-500">{providerRequests.length} solicitud{providerRequests.length === 1 ? "" : "es"}</span>
          </div>
          {providerRequests.map((r) => (
            <article key={r.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-semibold text-white">
                  {r.providerName}
                  {r.modelId && <span className="ml-2 font-mono text-xs font-normal text-zinc-400">{r.modelId}</span>}
                </p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {r.agentName ? `Para "${r.agentName}" · ` : ""}
                  {new Date(r.createdAt).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                {r.status === "pending" ? "En análisis" : r.status === "added" ? "Sumado" : r.status}
              </span>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
