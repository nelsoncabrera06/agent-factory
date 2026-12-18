"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const LINKS = [
  { href: "/dashboard", label: "Resumen", icon: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10" },
  { href: "/dashboard/agents", label: "Agentes", icon: "M9 3h6v3h3v12H6V6h3V3zM9 12h6M9 15h4" },
  { href: "/dashboard/agents/new", label: "Nuevo agente", icon: "M12 5v14M5 12h14" },
  { href: "/dashboard/billing", label: "Facturación", icon: "M3 7h18v12H3zM3 11h18M7 15h4" },
  { href: "/dashboard/support", label: "Soporte", icon: "M21 15a4 4 0 01-4 4H8l-5 3V7a4 4 0 014-4h10a4 4 0 014 4v8z" },
  { href: "/dashboard/account", label: "Mi cuenta", icon: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0" },
];

export function DashboardNav({ user }: { user: { name: string; email: string; company: string | null; role: string } }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  function isActive(href: string) {
    if (href === "/dashboard") return pathname === "/dashboard";
    if (href === "/dashboard/agents") return pathname === "/dashboard/agents" || (pathname.startsWith("/dashboard/agents/") && pathname !== "/dashboard/agents/new");
    return pathname === href || pathname.startsWith(href + "/");
  }

  async function logout() {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const nav = (
    <nav className="flex flex-1 flex-col gap-1">
      {[...LINKS, ...(user.role === "admin" ? [{ href: "/dashboard/admin", label: "Admin", icon: "M12 3l8 4v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V7l8-4z" }] : [])].map((l) => {
        const active = isActive(l.href);
        const isNew = l.href === "/dashboard/agents/new";
        return (
          <Link
            key={l.href}
            href={l.href}
            onClick={() => setOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${
              active
                ? "bg-violet-500/15 font-medium text-violet-200"
                : isNew
                  ? "text-zinc-400 hover:bg-white/5 hover:text-white"
                  : "text-zinc-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={l.icon} />
            </svg>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-white/5 bg-[#06070d]/90 px-4 py-3 backdrop-blur lg:hidden">
        <span className="text-sm font-semibold text-white">Agent<span className="text-violet-400">Factory</span></span>
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => setOpen((o) => !o)}>
          {open ? "Cerrar" : "Menú"}
        </button>
      </div>
      {open && (
        <div className="border-b border-white/5 bg-[#080a12] px-4 py-3 lg:hidden">
          {nav}
          <button onClick={logout} disabled={loggingOut} className="btn btn-ghost mt-3 w-full text-xs">Cerrar sesión</button>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-white/5 bg-[#080a12] p-4 lg:flex">
        <div className="mb-6 px-2 pt-1">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600">
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="3.4" />
                <path d="M12 3v4M12 17v4M4.2 7.5l3.5 2M16.3 14.5l3.5 2M4.2 16.5l3.5-2M16.3 9.5l3.5-2" strokeLinecap="round" />
              </svg>
            </span>
            <span className="text-sm font-semibold text-white">Agent<span className="text-violet-400">Factory</span></span>
          </Link>
        </div>
        {nav}
        <div className="mt-4 border-t border-white/5 pt-4">
          <div className="flex items-center gap-2.5 px-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-xs font-semibold text-violet-200">
              {initials || "AF"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-zinc-200">{user.name}</p>
              <p className="truncate text-[11px] text-zinc-500">{user.email}</p>
              {user.role === "admin" && <p className="text-[10px] font-semibold uppercase tracking-wider text-violet-400">Admin</p>}
              {user.role === "demo" && <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">Modo demo</p>}
            </div>
          </div>
          <button onClick={logout} disabled={loggingOut} className="mt-3 w-full rounded-lg px-3 py-1.5 text-left text-xs text-zinc-500 transition hover:bg-white/5 hover:text-zinc-300">
            {loggingOut ? "Saliendo…" : "Cerrar sesión"}
          </button>
        </div>
      </aside>
    </>
  );
}
