import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/login-form";
import { getCurrentUser } from "@/lib/auth";
import { getDingTalkLoginClientId } from "@/lib/dingtalk";
import { dingTalkLoginMessages } from "@/lib/dingtalk-login";
import { isDemoMode } from "@/lib/env";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[]; dingtalk?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  const returnTo = typeof params.returnTo === "string" ? params.returnTo : undefined;
  if (user && !returnTo) redirect("/projects");
  const dingTalkEnabled = !user && Boolean(await getDingTalkLoginClientId().catch(() => null));
  const status = typeof params.dingtalk === "string" && Object.hasOwn(dingTalkLoginMessages, params.dingtalk)
    ? params.dingtalk as keyof typeof dingTalkLoginMessages : undefined;
  return (
    <AuthShell>
      <LoginForm demoMode={isDemoMode} returnTo={returnTo} dingTalkEnabled={dingTalkEnabled}
        dingTalkError={status ? dingTalkLoginMessages[status] : undefined} />
    </AuthShell>
  );
}
