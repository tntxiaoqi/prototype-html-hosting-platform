import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { dingTalkManageUrl, type exchangeDingTalkIdentity } from "@/lib/dingtalk";
import { env } from "@/lib/env";
import { getClientIp } from "@/lib/security";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export const DINGTALK_LOGIN_STATE_PREFIX = "login.";
export const DINGTALK_LOGIN_COOKIE = "prototype_dingtalk_login";
export const DINGTALK_ONBOARDING_COOKIE = "prototype_dingtalk_onboarding";
export const DINGTALK_AUTHORIZATION_AGE = 5 * 60;
export const DINGTALK_ONBOARDING_AGE = 15 * 60;
export const DINGTALK_COMPLETE_PATH = "/login/dingtalk/complete";

export const dingTalkLoginMessages = {
  unavailable: "钉钉扫码登录暂未开放，请使用账号密码登录。",
  cancelled: "已取消钉钉授权。",
  invalid: "钉钉登录授权已失效，请重新扫码。",
  denied: "钉钉身份验证失败，请确认你属于企业应用的授权范围。",
  failed: "钉钉登录暂时不可用，请稍后重试。",
  disabled: "平台账号已停用，请联系管理员。",
  password_required: "请先用管理员发放的临时密码登录并修改密码。",
} as const;

type LoginStatus = keyof typeof dingTalkLoginMessages;
type Identity = Awaited<ReturnType<typeof exchangeDingTalkIdentity>>;
type LoginUser = { id: string; account: string; session_version: number };
type BoundUser = LoginUser & { status: "active" | "disabled"; must_change_password: boolean };
type PendingIdentity = { ding_user_id: string; ding_union_id: string; display_name: string; mobile: string | null; return_to: string };

const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const noncePattern = /^[A-Za-z0-9_-]{43}$/;

export function newDingTalkNonce() {
  return randomBytes(32).toString("base64url");
}

function tokenHash(...values: string[]) {
  return createHash("sha256").update(values.join(".")).digest("hex");
}

export function dingTalkLoginReturnTo(value?: string) {
  const fallback = dingTalkManageUrl("/projects")!;
  if (!value || value.length > 2048 || /[\\\p{C}]/u.test(value)) return fallback.href;
  try {
    if (value.startsWith("/") && !value.startsWith("//")) {
      const local = new URL(value, fallback.origin);
      const target = dingTalkManageUrl(local.pathname);
      if (!target || target.origin !== fallback.origin) return fallback.href;
      target.search = local.search;
      target.hash = local.hash;
      return target.href;
    }
    const url = new URL(value);
    const viewer = new URL(env.demoUrl);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password &&
        [fallback.origin, viewer.origin].includes(url.origin)) return url.href;
  } catch {
    return fallback.href;
  }
  return fallback.href;
}

export function dingTalkLoginRedirect(pathOrUrl: string | URL, status?: LoginStatus, returnTo?: string) {
  const url = typeof pathOrUrl === "string" ? dingTalkManageUrl(pathOrUrl)! : pathOrUrl;
  if (status) url.searchParams.set("dingtalk", status);
  if (returnTo) url.searchParams.set("returnTo", returnTo);
  return NextResponse.redirect(url, { status: 303, headers: privateHeaders });
}

export function dingTalkLoginJson(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: privateHeaders });
}

export function dingTalkLoginCookieName(name: string) {
  return dingTalkManageUrl("/")?.protocol === "https:" ? "__Host-" + name : name;
}

export function setDingTalkLoginCookie(response: NextResponse, name: string, value: string, maxAge: number) {
  const cookieName = dingTalkLoginCookieName(name);
  response.cookies.set(cookieName, value, {
    httpOnly: true, sameSite: "lax", secure: cookieName.startsWith("__Host-"), path: "/", maxAge,
  });
  return response;
}

export async function saveDingTalkAuthorization(state: string, browser: string, clientId: string, returnTo: string) {
  await query(
    `with expired as (delete from dingtalk_login_attempts where expires_at <= now())
     insert into dingtalk_login_attempts (token_hash, client_id, return_to, expires_at)
     values ($1, $2, $3, now() + $4::int * interval '1 second')`,
    [tokenHash(state, browser), clientId, returnTo, DINGTALK_AUTHORIZATION_AGE],
  );
}

export async function consumeDingTalkAuthorization(state: string, browser?: string) {
  if (!noncePattern.test(state.slice(DINGTALK_LOGIN_STATE_PREFIX.length)) || !browser || !noncePattern.test(browser)) return;
  const { rows } = await query<{ return_to: string; client_id: string }>(
    `delete from dingtalk_login_attempts
      where token_hash = $1 and ding_union_id is null and expires_at > now()
      returning return_to, client_id`,
    [tokenHash(state, browser)],
  );
  return rows[0];
}

export async function findDingTalkLoginUser(unionId: string) {
  const { rows } = await query<BoundUser>(
    `select u.id, u.account, u.status, u.session_version, u.must_change_password
       from user_dingtalk_bindings b join users u on u.id = b.user_id
      where b.ding_union_id = $1`,
    [unionId],
  );
  return rows[0];
}

export function normalizeDingTalkMobile(value: string) {
  const mobile = value.trim();
  if (!/^\+?[0-9 ()-]+$/.test(mobile)) return null;
  const normalized = mobile.replace(/[ ()-]/g, "");
  return /^\+?\d{7,15}$/.test(normalized) ? normalized : null;
}

export async function saveDingTalkOnboarding(identity: Identity, clientId: string, returnTo: string) {
  const token = newDingTalkNonce();
  await query(
    `insert into dingtalk_login_attempts
       (token_hash, client_id, return_to, expires_at, ding_user_id, ding_union_id, display_name, mobile)
     values ($1, $2, $3, now() + $4::int * interval '1 second', $5, $6, $7, $8)`,
    [
      tokenHash(token), clientId, returnTo, DINGTALK_ONBOARDING_AGE, identity.dingUserId,
      identity.dingUnionId, identity.displayName, normalizeDingTalkMobile(identity.mobile ?? ""),
    ],
  );
  return token;
}

export async function getDingTalkOnboarding(token: string | undefined, clientId: string) {
  if (!token || !noncePattern.test(token)) return;
  const { rows } = await query<Pick<PendingIdentity, "display_name" | "mobile">>(
    `select display_name, mobile from dingtalk_login_attempts
      where token_hash = $1 and client_id = $2 and ding_union_id is not null and expires_at > now()`,
    [tokenHash(token), clientId],
  );
  return rows[0];
}

export async function logDingTalkLogin(request: Request, user: LoginUser, success: boolean, db = { query }) {
  await db.query(
    "insert into login_logs (user_id, account, success, ip_address, user_agent) values ($1, $2, $3, $4, $5)",
    [user.id, user.account, success, getClientIp(request), request.headers.get("user-agent")],
  );
}

export async function setDingTalkSession(response: NextResponse, user: LoginUser) {
  response.cookies.set(SESSION_COOKIE, await createSessionToken(user.id, user.session_version), sessionCookieOptions());
  return response;
}

export class DingTalkOnboardingError extends Error {
  constructor(readonly reason: "department" | "mobile" | "duplicate") {
    super(reason);
  }
}

export async function createDingTalkAccount(
  request: Request,
  token: string | undefined,
  clientId: string,
  input: { name: string; departmentId: string; mobile?: string },
) {
  if (!token || !noncePattern.test(token)) return;
  return withTransaction(async (client) => {
    const { rows: [identity] } = await client.query<PendingIdentity>(
      `delete from dingtalk_login_attempts
        where token_hash = $1 and client_id = $2 and ding_union_id is not null and expires_at > now()
        returning ding_user_id, ding_union_id, display_name, mobile, return_to`,
      [tokenHash(token), clientId],
    );
    if (!identity) return;

    const mobile = identity.mobile ?? normalizeDingTalkMobile(input.mobile ?? "");
    if (input.mobile && !mobile) throw new DingTalkOnboardingError("mobile");
    const department = await client.query("select id from departments where id = $1 for key share", [input.departmentId]);
    if (!department.rowCount) throw new DingTalkOnboardingError("department");

    const { rows: [user] } = await client.query<LoginUser>(
      "insert into users (account, name, department_id, mobile) values ($1, $2, $3, $4) returning id, account, session_version",
      ["ding_" + randomBytes(16).toString("hex"), input.name, input.departmentId, mobile],
    );
    const binding = await client.query(
      `insert into user_dingtalk_bindings (user_id, ding_user_id, ding_union_id, display_name)
       values ($1, $2, $3, $4) on conflict do nothing`,
      [user.id, identity.ding_user_id, identity.ding_union_id, identity.display_name],
    );
    if (!binding.rowCount) throw new DingTalkOnboardingError("duplicate");
    await logDingTalkLogin(request, user, true, client);
    return { user, returnTo: identity.return_to };
  });
}
