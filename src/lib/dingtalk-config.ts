import "server-only";

import { query } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { decryptServerSecret, encryptServerSecret } from "@/lib/server-secret";

const purpose = "dingtalk-client-secret";

type DingTalkSettings = { clientId: string; agentId: string; clientSecret?: string; loginEnabled?: boolean };

export async function loadDingTalkCredentials() {
  if (isDemoMode) return null;
  const { rows: [row] } = await query<{
    client_id: string;
    agent_id: string;
    client_secret_encrypted: string;
    login_enabled: boolean;
  }>(
    "select client_id, agent_id, client_secret_encrypted, login_enabled from dingtalk_settings where singleton",
  );
  if (!row) return null;
  return {
    clientId: row.client_id,
    agentId: row.agent_id,
    clientSecret: decryptServerSecret(row.client_secret_encrypted, purpose),
    loginEnabled: row.login_enabled,
  };
}

export async function saveDingTalkSettings({ clientId, agentId, clientSecret, loginEnabled }: DingTalkSettings) {
  if (clientSecret === undefined) {
    const result = await query(
      "update dingtalk_settings set agent_id = $2, login_enabled = coalesce($3, login_enabled) where singleton and client_id = $1",
      [clientId, agentId, loginEnabled ?? null],
    );
    return result.rowCount === 1;
  }
  await query(
    `insert into dingtalk_settings (client_id, agent_id, client_secret_encrypted, login_enabled)
       values ($1, $2, $3, coalesce($4, false))
        on conflict (singleton) do update set client_id = excluded.client_id, agent_id = excluded.agent_id,
          client_secret_encrypted = excluded.client_secret_encrypted,
          login_enabled = coalesce($4, dingtalk_settings.client_id = excluded.client_id and dingtalk_settings.login_enabled)`,
    [clientId, agentId, encryptServerSecret(clientSecret, purpose), loginEnabled ?? null],
  );
  return true;
}
