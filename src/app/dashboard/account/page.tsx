import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AccountPanel } from "@/components/account-panel";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <AccountPanel readOnly={user.role === "demo"} />;
}
