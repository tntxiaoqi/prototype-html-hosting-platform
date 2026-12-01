export const AI_PROVIDERS = ["deepseek", "codex"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const aiProviders = {
  deepseek: {
    label: "DeepSeek",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro"],
    apiKeyUrl: "https://platform.deepseek.com/api_keys",
  },
  codex: {
    label: "Codex（OpenAI）",
    defaultModel: "gpt-6-sol",
    models: ["gpt-6-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"],
    apiKeyUrl: "https://platform.openai.com/api-keys",
  },
} satisfies Record<AiProvider, { label: string; defaultModel: string; models: string[]; apiKeyUrl: string }>;

export interface AiAssistantConfiguration {
  activeProvider: AiProvider;
  providers: Record<AiProvider, {
    model: string;
    configured: boolean;
    source: "database" | "environment" | null;
  }>;
}
