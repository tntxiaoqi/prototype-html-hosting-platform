import { AiAssistantSettings } from "@/components/ai-assistant-settings";
import { DingTalkSettings } from "@/components/dingtalk-settings";
import { PagePanel } from "@/components/page-panel";
import { SystemSettingsNav } from "@/components/system-settings-nav";
import { getAiAssistantConfiguration } from "@/lib/ai-assistant-config";
import { requireSuperAdmin } from "@/lib/auth";
import { dingTalkCallbackUrl } from "@/lib/dingtalk";
import { loadDingTalkCredentials } from "@/lib/dingtalk-config";
import { isDemoMode } from "@/lib/env";

export default async function SystemSettingsPage({ searchParams }: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  await requireSuperAdmin();
  const { tab } = await searchParams;
  if (tab === "dingtalk") {
    const saved = await loadDingTalkCredentials();
    return (
      <PagePanel title="钉钉配置" actions={<SystemSettingsNav selected="dingtalk" />}>
        <DingTalkSettings
          clientId={saved?.clientId ?? ""}
          agentId={saved?.agentId ?? ""}
          secretSaved={Boolean(saved?.clientSecret)}
          callbackUrl={dingTalkCallbackUrl()?.href ?? ""}
          loginEnabled={saved?.loginEnabled ?? false}
          demoMode={isDemoMode}
        />
      </PagePanel>
    );
  }
  return (
    <AiAssistantSettings initialConfiguration={await getAiAssistantConfiguration()} demoMode={isDemoMode}
      navigation={<SystemSettingsNav selected="ai-assistant" />} />
  );
}
