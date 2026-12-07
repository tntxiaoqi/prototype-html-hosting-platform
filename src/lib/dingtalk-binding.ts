import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { withBasePath } from "@/lib/app-path";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { dingTalkManageUrl, isDingTalkConfigured } from "@/lib/dingtalk";
import { env, isDemoMode } from "@/lib/env";
import { SESSION_COOKIE } from "@/lib/session";

export const DINGTALK_STATE_COOKIE = "prototype_dingtalk_state";
const STATE_MAX_AGE = 5 * 60;

export const dingTalkBindingMessages = {
  bound: "已绑定钉钉账号。",
  unbound: "已解除钉钉绑定。",
  duplicate: "此平台账号或钉钉账号已绑定。请先解除原有绑定。",
  invalid: "绑定授权已失效，请重新发起。",
  cancelled: "已取消钉钉授权。",
  unavailable: "平台尚未配置钉钉通知。",
  password_required: "钉钉是当前唯一可用的登录方式，请联系管理员设置密码后再解绑。",
  denied: "钉钉身份验证失败。请确认当前账号属于应用所在企业，并在应用授权范围内。",
  failed: "钉钉绑定暂时无法更新，请稍后重试。",
} as const;

type BindingStatus = keyof typeof dingTalkBindingMessages;

function signState(state: string, userId: string, session: string) {
  const key = process.env.SESSION_SIGNING_SECRET ?? env.sessionSigningSecret;
  if (!key || key.length < 32) throw new Error("SESSION_SIGNING_SECRET 至少需要 32 个字符");
  return createHmac("sha256", key).update(JSON.stringify(["dingtalk-bind-v1", state, userId, session])).digest("base64url");
}

export function createDingTalkState(userId: string, session: string, now = Date.now()) {
  const state = `${now + STATE_MAX_AGE * 1_000}.${randomBytes(32).toString("base64url")}`;
  return { state, cookie: `${state}.${signState(state, userId, session)}` };
}

export function verifyDingTalkState(cookie: string | undefined, state: string | null, userId: string, session: string, now = Date.now()) {
  if (!cookie || !state || !/^\d{13}\.[A-Za-z0-9_-]{43}$/.test(state)) return false;
  const expiresAt = Number(state.split(".", 1)[0]);
  if (expiresAt <= now || expiresAt > now + STATE_MAX_AGE * 1_000) return false;
  const expected = `${state}.${signState(state, userId, session)}`;
  const actual = Buffer.from(cookie);
  const signed = Buffer.from(expected);
  return actual.length === signed.length && timingSafeEqual(actual, signed);
}

export function setDingTalkStateCookie(response: NextResponse, value: string, consume = false) {
  const endpoint = dingTalkManageUrl("/api/dingtalk");
  response.cookies.set(DINGTALK_STATE_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: endpoint?.protocol === "https:",
    path: endpoint?.pathname ?? withBasePath("/api/dingtalk"),
    maxAge: consume ? 0 : STATE_MAX_AGE,
  });
  return response;
}

export function dingTalkRedirect(request: Request, page: "/login" | "/profile", status?: BindingStatus) {
  const url = dingTalkManageUrl(page) ?? new URL(withBasePath(page), request.url);
  if (status) url.searchParams.set("dingtalk", status);
  return privateRedirect(url);
}

export function privateRedirect(url: URL) {
  return NextResponse.redirect(url, {
    status: 303,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

export function isDingTalkRequestAllowed(request: NextRequest, requireSameOrigin: boolean) {
  const canonical = dingTalkManageUrl("/api/dingtalk");
  if (!canonical) return false;
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return host.toLowerCase() === canonical.host.toLowerCase() &&
    (!requireSameOrigin || request.headers.get("origin") === canonical.origin);
}

export async function getDingTalkBindingSession(request: NextRequest) {
  const user = await getCurrentUser();
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  return user && session ? { userId: user.id, session } : null;
}

export async function isDingTalkBindingAvailable() {
  return !isDemoMode && isDingTalkConfigured();
}

const usablePassword = "password_hash is not null and (temp_password_expires_at is null or temp_password_expires_at > now())";

export async function getDingTalkBinding(userId: string) {
  if (isDemoMode) return null;
  const { rows } = await query<{ display_name: string; can_unbind: boolean }>(
    `select b.display_name, (${usablePassword}) as can_unbind
       from user_dingtalk_bindings b join users u on u.id = b.user_id where b.user_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function bindDingTalkIdentity(
  userId: string,
  identity: { dingUserId: string; dingUnionId: string; displayName: string },
): Promise<"bound" | "duplicate"> {
  const { rowCount } = await query(
    `insert into user_dingtalk_bindings (user_id, ding_user_id, ding_union_id, display_name)
     values ($1, $2, $3, $4) on conflict do nothing`,
    [userId, identity.dingUserId, identity.dingUnionId, identity.displayName],
  );
  return rowCount ? "bound" : "duplicate";
}

export async function unbindDingTalkIdentity(userId: string) {
  const { rows: [result] } = await query<{ allowed: boolean }>(
    `with eligible as (select 1 from users where id = $1 and ${usablePassword}),
          removed as (delete from user_dingtalk_bindings where user_id = $1 and exists (select 1 from eligible))
     select exists (select 1 from eligible) as allowed`,
    [userId],
  );
  return result.allowed;
}
