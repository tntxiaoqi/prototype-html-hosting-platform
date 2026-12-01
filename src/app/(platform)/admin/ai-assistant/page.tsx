import { AiAssistantSettings } from "@/components/ai-assistant-settings";
import { requireSuperAdmin } from "@/lib/auth";
import { getAiAssistantConfiguration } from "@/lib/ai-assistant-config";
import { isDemoMode } from "@/lib/env";

export default async function AiAssistantPage() {
  await requireSuperAdmin();
  return <AiAssistantSettings initialConfiguration={await getAiAssistantConfiguration()} demoMode={isDemoMode} />;
}
