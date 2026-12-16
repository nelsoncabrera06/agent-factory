import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { Logo } from "@/components/logo";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <div className="bg-grid flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="mb-8"><Logo /></div>
      <div className="card w-full max-w-md p-7 sm:p-8">
        <AuthForm mode="login" />
      </div>
      <Link href="/" className="mt-6 text-sm text-zinc-500 hover:text-zinc-300">← Volver a la landing</Link>
    </div>
  );
}
