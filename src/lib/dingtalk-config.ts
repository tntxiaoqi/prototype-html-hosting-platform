import "server-only";

import { query } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { decryptServerSecret, encryptServerSecret } from "@/lib/server-secret";

const purpose = "dingtalk-client-secret";

type DingTalkSettings = { clientId: string; agentId: string; clientSecret?: string };

export async function loadDingTalkCredentials() {
  if (isDemoMode) return null;
  const { rows: [row] } = await query<{ client_id: string; agent_id: string; client_secret_encrypted: string }>(
    "select client_id, agent_id, client_secret_encrypted from dingtalk_settings where singleton",
  );
  if (!row) return null;
  return {
    clientId: row.client_id,
    agentId: row.agent_id,
    clientSecret: decryptServerSecret(row.client_secret_encrypted, purpose),
  };
}

export async function saveDingTalkSettings({ clientId, agentId, clientSecret }: DingTalkSettings) {
  if (clientSecret === undefined) {
    const result = await query("update dingtalk_settings set agent_id = $2 where singleton and client_id = $1", [clientId, agentId]);
    return result.rowCount === 1;
  }
  await query(
    `insert into dingtalk_settings (client_id, agent_id, client_secret_encrypted) values ($1, $2, $3)
        on conflict (singleton) do update set client_id = excluded.client_id, agent_id = excluded.agent_id,
          client_secret_encrypted = excluded.client_secret_encrypted`,
    [clientId, agentId, encryptServerSecret(clientSecret, purpose)],
  );
  return true;
}
