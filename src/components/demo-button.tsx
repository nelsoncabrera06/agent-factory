"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DemoButton({ className = "btn btn-ghost" }: { className?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function enter() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "No se pudo entrar al modo demo");
        setLoading(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("No se pudo entrar al modo demo");
      setLoading(false);
    }
  }

  return (
    <>
      <button type="button" onClick={enter} disabled={loading} className={className} title="Entrar como invitado (solo lectura)">
        {loading ? "Entrando…" : "Demo"}
      </button>
      {error && <span className="sr-only" role="alert">{error}</span>}
    </>
  );
}
