import "server-only";

import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { decryptServerSecret, encryptServerSecret } from "@/lib/server-secret";
import { aiProviders, type AiAssistantConfiguration, type AiProvider } from "@/lib/ai-assistant-providers";

interface ProviderSettings {
  active_provider: AiProvider;
  deepseek_encrypted_api_key: string | null;
  codex_encrypted_api_key: string | null;
  deepseek_model: string;
  codex_model: string;
}

const configQuery = `select active_provider, deepseek_encrypted_api_key, codex_encrypted_api_key, deepseek_model, codex_model
  from ai_assistant_configuration where singleton`;
const encryptedKeyColumn = { deepseek: "deepseek_encrypted_api_key", codex: "codex_encrypted_api_key" } as const;
const modelColumn = { deepseek: "deepseek_model", codex: "codex_model" } as const;
const purpose = { deepseek: "deepseek-api-key", codex: "codex-api-key" } as const;

async function readSettings(client?: PoolClient, lock?: "share" | "update") {
  if (isDemoMode) return undefined;
  if (client) {
    const sql = lock ? `${configQuery} for ${lock}` : configQuery;
    return (await client.query<ProviderSettings>(sql)).rows[0];
  }
  return (await query<ProviderSettings>(configQuery)).rows[0];
}

function getCredential(settings: ProviderSettings | undefined, provider: AiProvider) {
  if (isDemoMode) return { key: null, source: null };
  const saved = settings?.[encryptedKeyColumn[provider]];
  if (saved) return { key: decryptServerSecret(saved, purpose[provider]), source: "database" as const };
  const key = provider === "deepseek" ? process.env.DEEPSEEK_API_KEY?.trim() || null : null;
  return { key, source: key ? "environment" as const : null };
}

export async function getActiveAiAssistant(client?: PoolClient, lock?: "share") {
  const settings = await readSettings(client, lock);
  const provider = settings?.active_provider ?? "deepseek";
  return { provider, ...getProviderSettings(settings, provider) };
}

function getProviderSettings(settings: ProviderSettings | undefined, provider: AiProvider) {
  return {
    apiKey: getCredential(settings, provider).key,
    model: settings?.[modelColumn[provider]] ?? aiProviders[provider].defaultModel,
  };
}

export async function getAiAssistantSettings(provider: AiProvider) {
  return getProviderSettings(await readSettings(), provider);
}

export async function getAiAssistantConfiguration(): Promise<AiAssistantConfiguration> {
  const settings = await readSettings();
  const summarize = (provider: AiProvider) => {
    const { key, source } = getCredential(settings, provider);
    const model = settings?.[modelColumn[provider]] ?? aiProviders[provider].defaultModel;
    return { configured: Boolean(key), source, model };
  };
  return {
    activeProvider: settings?.active_provider ?? "deepseek",
    providers: { deepseek: summarize("deepseek"), codex: summarize("codex") },
  };
}

export async function saveAiAssistant(provider: AiProvider, verifiedKey: string, replaceKey: boolean, model: string) {
  return withTransaction(async (client) => {
    const settings = await readSettings(client, "update");
    if (!settings || (!replaceKey && getCredential(settings, provider).key !== verifiedKey)) return false;
    if (replaceKey) {
      await client.query(
        `update ai_assistant_configuration set active_provider = $1, ${modelColumn[provider]} = $2, ${encryptedKeyColumn[provider]} = $3
          where singleton`,
        [provider, model, encryptServerSecret(verifiedKey, purpose[provider])],
      );
    } else {
      await client.query(
        `update ai_assistant_configuration set active_provider = $1, ${modelColumn[provider]} = $2 where singleton`,
        [provider, model],
      );
    }
    if (settings.active_provider !== provider) {
      await client.query("update projects set analysis_enabled = false where analysis_enabled");
      await client.query(
        `update project_version_analyses set status = 'unconfigured', claim_token = null, lease_until = null, error = null
          where status in ('queued', 'running')`,
      );
    }
    return true;
  });
}
