import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { DashboardNav } from "@/components/dashboard-nav";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const isDemo = user.role === "demo";

  return (
    <div className="min-h-screen">
      {isDemo && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-400/30 bg-amber-500/15 px-4 py-2 text-center text-xs font-medium text-amber-200">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 pulse-dot" />
          <span>
            <strong className="font-semibold">Modo demo</strong> · Estás explorando como invitado. Podés navegar todo el panel, pero no se crean agentes ni se ejecutan acciones reales.
          </span>
        </div>
      )}
      <div className="flex min-h-screen flex-col lg:flex-row">
        <DashboardNav user={{ name: user.name, email: user.email, company: user.company, role: user.role }} />
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
