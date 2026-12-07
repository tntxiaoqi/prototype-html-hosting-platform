import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { DingTalkOnboardingForm } from "@/components/dingtalk-onboarding-form";
import { getCurrentUser } from "@/lib/auth";
import { listDepartments } from "@/lib/data";
import { getDingTalkLoginClientId } from "@/lib/dingtalk";
import { DINGTALK_ONBOARDING_COOKIE, dingTalkLoginCookieName, getDingTalkOnboarding } from "@/lib/dingtalk-login";

export default async function DingTalkCompletePage() {
  const user = await getCurrentUser({ allowMustChangePassword: true });
  if (user) redirect(user.mustChangePassword ? "/change-password" : "/projects");

  const token = (await cookies()).get(dingTalkLoginCookieName(DINGTALK_ONBOARDING_COOKIE))?.value;
  if (!token) redirect("/login?dingtalk=invalid");
  const clientId = await getDingTalkLoginClientId().catch(() => null);
  if (!clientId) redirect("/login?dingtalk=unavailable");
  const identity = await getDingTalkOnboarding(token, clientId);
  if (!identity) redirect("/login?dingtalk=invalid");

  return (
    <AuthShell>
      <DingTalkOnboardingForm
        displayName={identity.display_name.slice(0, 20).replace(/\p{Cs}$/u, "")}
        dingTalkMobile={identity.mobile}
        departments={await listDepartments()}
      />
    </AuthShell>
  );
}
