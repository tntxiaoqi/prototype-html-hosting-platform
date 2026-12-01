import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <AppShell user={user} showNotifications={!isDemoMode}>{children}</AppShell>;
}
