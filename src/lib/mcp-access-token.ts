import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { mapProfile } from "@/lib/auth";
import { query } from "@/lib/db";
import { userDepartmentColumns } from "@/lib/department-memberships";
import { mcpAvailable, isMcpHttpsRequest } from "@/lib/mcp-availability";
import { decryptServerSecret, encryptServerSecret } from "@/lib/server-secret";

const purpose = "mcp-access-token";

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function mcpJson(data: object, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

export async function authenticateMcp(request: Request) {
  if (!mcpAvailable || !isMcpHttpsRequest(request)) {
    return { response: mcpJson({ message: "MCP 接入需要 HTTPS 管理地址和独立的预览地址", code: "MCP_UNAVAILABLE" }, 503) };
  }
  const token = /^Bearer (oxy_mcp_[\w-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (token) {
    const result = await query(
      `select u.id, u.account, u.name, u.department_id, d.name as department_name,
              u.role, u.status, u.must_change_password, u.temp_password_expires_at,
              u.storage_quota_bytes, u.created_at, ${userDepartmentColumns}
         from mcp_access_tokens t join users u on u.id = t.user_id
         join departments d on d.id = u.department_id
        where t.token_hash = $1 and t.session_version = u.session_version
          and u.status = 'active' and not u.must_change_password`,
      [tokenHash(token)],
    );
    if (result.rows[0]) return { actor: mapProfile(result.rows[0]) };
  }
  const response = mcpJson({ message: "MCP Token 无效，请在 MCP 接入页重新复制配置", code: "INVALID_TOKEN" }, 401);
  response.headers.set("www-authenticate", 'Bearer realm="oxygen-prototype"');
  return { response };
}

export async function loadMcpToken(userId: string) {
  const result = await query<{ encrypted_token: string }>(
    `select t.encrypted_token from mcp_access_tokens t join users u on u.id = t.user_id
      where t.user_id = $1 and t.session_version = u.session_version
        and u.status = 'active' and not u.must_change_password`,
    [userId],
  );
  return result.rows[0]?.encrypted_token ?? null;
}

export function decryptMcpToken(ciphertext: string | null) {
  return decryptServerSecret(ciphertext, purpose);
}

export async function issueMcpToken(userId: string, rotate: boolean) {
  const token = `oxy_mcp_${randomBytes(32).toString("base64url")}`;
  const ciphertext = encryptServerSecret(token, purpose);
  const result = await query(
    `insert into mcp_access_tokens (user_id, token_hash, encrypted_token, session_version)
     select id, $2, $3, session_version from users
      where id = $1 and status = 'active' and not must_change_password
     on conflict (user_id) do update
       set token_hash = excluded.token_hash, encrypted_token = excluded.encrypted_token,
           session_version = excluded.session_version
     where $4 or mcp_access_tokens.session_version <> excluded.session_version
     returning user_id`,
    [userId, tokenHash(token), ciphertext, rotate],
  );
  return result.rowCount ? token : decryptMcpToken(await loadMcpToken(userId));
}

export async function revokeMcpToken(userId: string) {
  await query("delete from mcp_access_tokens where user_id = $1", [userId]);
}
