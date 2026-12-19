import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/logo";

export const dynamic = "force-dynamic";

const GOOGLE_ERRORS: Record<string, string> = {
  google_config: "El login con Google no está configurado todavía.",
  google_denied: "Cancelaste el login con Google.",
  google_state: "La sesión de Google expiró; probá de nuevo.",
  google_token: "No se pudo validar el login con Google.",
  google_userinfo: "Google no devolvió tu email; probá de nuevo.",
  google_unverified: "Tu email de Google no está verificado.",
  google_conflict: "Ese email ya está vinculado a otra cuenta de Google.",
  google_error: "Algo falló con el login de Google; probá de nuevo.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error ? GOOGLE_ERRORS[error] ?? GOOGLE_ERRORS.google_error : "";
  return (
    <div className="bg-grid flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="mb-8"><Logo /></div>
      <div className="card w-full max-w-md p-7 sm:p-8">
        {message && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{message}</div>
        )}
        <AuthForm mode="login" />
      </div>
      <Link href="/" className="mt-6 text-sm text-zinc-500 hover:text-zinc-300">← Volver al home</Link>
    </div>
  );
}
