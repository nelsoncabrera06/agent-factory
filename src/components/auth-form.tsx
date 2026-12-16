"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const isRegister = mode === "register";
  const [form, setForm] = useState({ name: "", company: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function set(k: keyof typeof form, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Algo salió mal");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor");
    } finally {
      setLoading(false);
    }
  }

  function fillDemo() {
    setForm({ name: "", company: "", email: "demo@agentfactory.dev", password: "demo1234" });
    setError("");
  }

  return (
    <div className="w-full max-w-md">
      <h1 className="text-2xl font-semibold tracking-tight text-white">
        {isRegister ? "Creá tu cuenta" : "Bienvenido de vuelta"}
      </h1>
      <p className="mt-2 text-sm text-zinc-400">
        {isRegister
          ? "En 2 minutos tenés tu primer agente corriendo. Te regalamos $5 en créditos de prueba."
          : "Ingresá para administrar tus agentes, consumo y facturación."}
      </p>

      <form onSubmit={submit} className="mt-7 space-y-4">
        {isRegister && (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Nombre</label>
              <input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Nelson Cabrera" autoComplete="name" required />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Empresa <span className="text-zinc-600">(opcional)</span></label>
              <input className="input" value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Mi PyME SRL" autoComplete="organization" />
            </div>
          </>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">Email</label>
          <input className="input" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="vos@email.com" autoComplete="email" required />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-400">Contraseña</label>
          <input
            className="input"
            type="password"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            placeholder={isRegister ? "Mínimo 8 caracteres" : "Tu contraseña"}
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
            minLength={isRegister ? 8 : undefined}
          />
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>
        )}

        <button type="submit" className="btn btn-primary w-full py-2.5" disabled={loading}>
          {loading ? "Un momento…" : isRegister ? "Crear cuenta y empezar" : "Ingresar"}
        </button>
      </form>

      {!isRegister && (
        <button type="button" onClick={fillDemo} className="btn btn-ghost mt-3 w-full text-xs">
          Usar cuenta demo (demo@agentfactory.dev)
        </button>
      )}

      <p className="mt-6 text-center text-sm text-zinc-500">
        {isRegister ? (
          <>
            ¿Ya tenés cuenta?{" "}
            <Link href="/login" className="font-medium text-violet-400 hover:text-violet-300">Ingresá</Link>
          </>
        ) : (
          <>
            ¿No tenés cuenta?{" "}
            <Link href="/register" className="font-medium text-violet-400 hover:text-violet-300">Creá una gratis</Link>
          </>
        )}
      </p>
    </div>
  );
}
