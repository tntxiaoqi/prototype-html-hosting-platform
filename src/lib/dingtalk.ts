import "server-only";

import { z } from "zod";
import { appBasePath, prefixWithBasePath } from "@/lib/app-path";
import { loadDingTalkCredentials } from "@/lib/dingtalk-config";
import { env, isDemoMode } from "@/lib/env";

const API = "https://api.dingtalk.com";
const OAPI = "https://oapi.dingtalk.com";
const CALLBACK_PATH = "/api/dingtalk/callback";
const TIMEOUT_MS = 8_000;
const invalidAppTokenCodes = new Set([40001, 40014, 42001]);
const transientCodes = new Set([-1, 88, 90002, ...invalidAppTokenCodes]);
const accessTokenSchema = z.string().trim().min(1).max(4_096);
const userIdSchema = z.string().min(1).max(128).regex(/^[^,\s\p{C}]+$/u);
const unionIdSchema = z.string().min(1).max(100).regex(/^[^\s\p{C}]+$/u);
const homeSchema = z.object({ unionId: unionIdSchema, nick: z.string().trim().min(1).max(200), mobile: z.unknown().optional() });
const integerCode = z.union([z.number(), z.string().regex(/^-?\d+$/).transform(Number)]).pipe(z.number().int());
const organizationUserSchema = z.object({ result: z.object({ userid: userIdSchema, contact_type: integerCode.optional() }) });
const errorCodeSchema = z.object({ errcode: integerCode });
const sendTaskSchema = z.object({ task_id: z.number().int().positive() });

type AppAccessToken = { accessToken: string; expireIn: number };
let appTokenCache: { configKey: string; expiresAt: number; token: string } | undefined;
let appTokenRequest: { configKey: string; pending: Promise<AppAccessToken> } | undefined;

export class DingTalkError extends Error {
  constructor(message: string, public readonly retryable: boolean) {
    super(message);
    this.name = "DingTalkError";
  }
}

function webUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

export function dingTalkManageUrl(pathname: string) {
  const base = webUrl(process.env.MANAGE_URL?.trim() || env.manageUrl);
  if (!base || base.search || base.hash) return undefined;
  const basePath = prefixWithBasePath(base.pathname.replace(/\/+$/g, "") || "/", appBasePath).replace(/\/+$/g, "");
  return new URL(prefixWithBasePath(pathname, basePath), base.origin);
}

export function dingTalkCallbackUrl() {
  const url = dingTalkManageUrl(CALLBACK_PATH);
  return url && (url.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ? url : undefined;
}

async function config() {
  const redirect = dingTalkCallbackUrl();
  const sessionKey = process.env.SESSION_SIGNING_SECRET ?? env.sessionSigningSecret;
  if (!redirect || !sessionKey || sessionKey.length < 32) return undefined;
  const settings = await loadDingTalkCredentials();
  if (!settings?.clientSecret) return undefined;
  return {
    clientId: settings.clientId, clientSecret: settings.clientSecret, agentId: Number(settings.agentId),
    loginEnabled: settings.loginEnabled, redirect,
  };
}

export async function isDingTalkConfigured() {
  return Boolean(await config());
}

async function configuredApp() {
  const app = await config();
  if (!app) throw new DingTalkError("平台尚未配置钉钉通知", false);
  return app;
}

export async function getDingTalkLoginClientId() {
  if (isDemoMode) return null;
  const app = await config();
  return app?.loginEnabled ? app.clientId : null;
}

export async function createDingTalkAuthorizationUrl(state: string, loginClientId?: string) {
  const app = await configuredApp();
  if (loginClientId && (!app.loginEnabled || app.clientId !== loginClientId)) {
    throw new DingTalkError("钉钉扫码登录配置已变更", false);
  }
  const url = new URL("https://login.dingtalk.com/oauth2/auth");
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: app.redirect.href,
    response_type: "code",
    scope: "openid",
    state,
    prompt: "consent",
  }).toString();
  return url;
}

function invalidReply() {
  return new DingTalkError("钉钉返回的响应格式无效", true);
}

function parseReply<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw invalidReply();
  return result.data;
}

async function callDingTalk(request: typeof fetch, endpoint: string | URL, options: RequestInit = {}) {
  try {
    const response = await request(endpoint, {
      ...options,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new DingTalkError(retryable ? "钉钉服务暂时不可用" : "钉钉请求未获授权或配置无效", retryable);
    }
    return await response.json() as unknown;
  } catch (error) {
    if (error instanceof DingTalkError) throw error;
    throw new DingTalkError("暂时无法连接钉钉服务", true);
  }
}

function postJson(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

type AppCredentials = { clientId: string; clientSecret: string };

async function fetchAppToken(app: AppCredentials, request: typeof fetch) {
  const response = await callDingTalk(request, `${API}/v1.0/oauth2/accessToken`, postJson({
    appKey: app.clientId, appSecret: app.clientSecret,
  }));
  return parseReply(z.object({ accessToken: accessTokenSchema, expireIn: z.number().finite().positive() }), response);
}

export async function testDingTalkConnection(app: AppCredentials) {
  await fetchAppToken(app, fetch);
}

async function organizationToken(app: AppCredentials, request: typeof fetch) {
  if (request !== fetch) return (await fetchAppToken(app, request)).accessToken;
  const configKey = JSON.stringify([app.clientId, app.clientSecret]);
  if (appTokenCache?.configKey === configKey && appTokenCache.expiresAt > Date.now()) return appTokenCache.token;
  if (appTokenRequest?.configKey === configKey) return (await appTokenRequest.pending).accessToken;
  const pending = fetchAppToken(app, request);
  appTokenRequest = { configKey, pending };
  try {
    const { accessToken, expireIn } = await pending;
    if (appTokenRequest?.pending === pending) {
      appTokenCache = { configKey, token: accessToken, expiresAt: Date.now() + Math.max(0, Math.min(expireIn, 7_200) - 60) * 1_000 };
    }
    return accessToken;
  } finally {
    if (appTokenRequest?.pending === pending) appTokenRequest = undefined;
  }
}

async function callOrganization(request: typeof fetch, endpoint: string, token: string, body: object) {
  const url = new URL(endpoint, OAPI);
  url.searchParams.set("access_token", token);
  const result = await callDingTalk(request, url, postJson(body));
  const { errcode } = parseReply(errorCodeSchema, result);
  if (errcode === 0) return result;
  if (invalidAppTokenCodes.has(errcode) && appTokenCache?.token === token) appTokenCache = undefined;
  const retryable = transientCodes.has(errcode);
  throw new DingTalkError(retryable ? "钉钉服务暂时不可用" : "钉钉企业应用无权执行此操作", retryable);
}

export async function exchangeDingTalkIdentity(code: string, request: typeof fetch = fetch, loginClientId?: string) {
  const app = await configuredApp();
  if (loginClientId && (!app.loginEnabled || app.clientId !== loginClientId)) {
    throw new DingTalkError("钉钉扫码登录配置已变更", false);
  }
  const tokenResponse = await callDingTalk(request, `${API}/v1.0/oauth2/userAccessToken`, postJson({
    clientId: app.clientId, clientSecret: app.clientSecret, code, grantType: "authorization_code",
  }));
  const { accessToken } = parseReply(z.object({ accessToken: accessTokenSchema }), tokenResponse);
  const { nick, unionId, mobile } = parseReply(homeSchema, await callDingTalk(request, `${API}/v1.0/contact/users/me`, {
    headers: { "x-acs-dingtalk-access-token": accessToken },
  }));
  const appToken = await organizationToken(app, request);
  const member = parseReply(organizationUserSchema, await callOrganization(request, "/topapi/user/getbyunionid", appToken, { unionid: unionId }));
  if (member.result.contact_type !== 0) throw new DingTalkError("仅支持绑定当前企业内的钉钉成员", false);
  return {
    dingUserId: member.result.userid, dingUnionId: unionId, displayName: nick,
    ...(typeof mobile === "string" ? { mobile } : {}),
  };
}

export async function sendDingTalkUpdate(
  dingUserId: string,
  message: { projectName: string; version: number; url: string },
  request: typeof fetch = fetch,
  tokenRequest: typeof fetch = request,
): Promise<void> {
  if (!Number.isSafeInteger(message.version) || message.version < 1) {
    throw new DingTalkError("钉钉通知的收件人或版本链接无效", false);
  }
  const suffix = `」已发布 V${message.version}，点击查看版本历史。`;
  const projectName = Array.from(message.projectName.replace(/[\p{C}]/gu, " ").trim())
    .slice(0, 99 - suffix.length).join("");
  await sendDingTalkLink(dingUserId, { title: "关注的原型已更新", text: `「${projectName}${suffix}`, url: message.url }, request, tokenRequest);
}

export async function sendDingTalkLink(
  dingUserId: string,
  message: { title: string; text: string; url: string },
  request: typeof fetch = fetch,
  tokenRequest: typeof fetch = request,
) {
  const app = await configuredApp();
  const target = webUrl(message.url);
  if (!userIdSchema.safeParse(dingUserId).success || !target) {
    throw new DingTalkError("钉钉通知的收件人或链接无效", false);
  }
  if (isDemoMode && request === fetch) throw new DingTalkError("演示模式未启用钉钉通知", false);
  const text = Array.from(message.text.replace(/[\p{C}]/gu, " ").trim()).slice(0, 100).join("");
  const markdown = text.replace(/[\\`*_{}[\]()<>#+.!|~=:-]/g, "\\$&");
  const token = await organizationToken(app, tokenRequest);
  const task = await callOrganization(request, "/topapi/message/corpconversation/asyncsend_v2", token, {
    agent_id: app.agentId,
    userid_list: dingUserId,
    to_all_user: false,
    msg: {
      msgtype: "action_card",
      action_card: {
        title: message.title,
        markdown,
        single_title: "查看详情",
        single_url: target.href,
      },
    },
  });
  parseReply(sendTaskSchema, task);
}
