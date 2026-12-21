"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const isRegister = mode === "register";
  const [form, setForm] = useState({ name: "", company: "", email: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function set(k: keyof typeof form, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (isRegister && form.password !== form.confirmPassword) {
      setError("Las contraseñas no coinciden");
      return;
    }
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
    setForm({ name: "", company: "", email: "invitado@agentfactory.dev", password: "demo1234", confirmPassword: "" });
    setError("");
  }

  return (
    <div className="w-full max-w-md">
      <h1 className="text-2xl font-semibold tracking-tight text-white">
        {isRegister ? "Creá tu cuenta" : "Bienvenido de vuelta"}
      </h1>
      <p className="mt-2 text-sm text-zinc-400">
        {isRegister
          ? "En 2 minutos tenés tu primer agente corriendo. Traés tu API key (BYOK) y pagás solo el plan."
          : "Ingresá para administrar tus agentes, consumo y facturación."}
      </p>

      <a href="/api/auth/google" className="btn btn-ghost mt-6 flex w-full items-center justify-center gap-2 py-2.5">
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.9 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.1-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.6l6.2 5.2C36.9 40.4 44 35 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        Continuar con Google
      </a>
      <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-zinc-600">
        <span className="h-px flex-1 bg-white/10" />o con email<span className="h-px flex-1 bg-white/10" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        {isRegister && (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Nombre</label>
              <input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Juan Pérez" autoComplete="name" required />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Empresa <span className="text-zinc-600">(opcional)</span></label>
              <input className="input" value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Mi Empresa SRL" autoComplete="organization" />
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
        {isRegister && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Confirmar contraseña</label>
            <input
              className="input"
              type="password"
              value={form.confirmPassword}
              onChange={(e) => set("confirmPassword", e.target.value)}
              placeholder="Repetí tu contraseña"
              autoComplete="new-password"
              required
              minLength={8}
            />
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>
        )}

        <button type="submit" className="btn btn-primary w-full py-2.5" disabled={loading}>
          {loading ? "Un momento…" : isRegister ? "Crear cuenta y empezar" : "Ingresar"}
        </button>
      </form>

      {!isRegister && (
        <button type="button" onClick={fillDemo} className="btn btn-ghost mt-3 w-full text-xs">
          Usar cuenta demo (solo lectura)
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
