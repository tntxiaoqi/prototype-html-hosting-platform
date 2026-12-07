import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { DingTalkError, exchangeDingTalkIdentity, getDingTalkLoginClientId } from "@/lib/dingtalk";
import {
  bindDingTalkIdentity, DINGTALK_STATE_COOKIE, dingTalkRedirect, getDingTalkBindingSession,
  isDingTalkBindingAvailable, isDingTalkRequestAllowed, setDingTalkStateCookie, verifyDingTalkState,
} from "@/lib/dingtalk-binding";
import {
  consumeDingTalkAuthorization, DINGTALK_COMPLETE_PATH, DINGTALK_LOGIN_COOKIE, DINGTALK_LOGIN_STATE_PREFIX,
  DINGTALK_ONBOARDING_AGE, DINGTALK_ONBOARDING_COOKIE, dingTalkLoginCookieName, dingTalkLoginRedirect, findDingTalkLoginUser,
  logDingTalkLogin, saveDingTalkOnboarding, setDingTalkLoginCookie, setDingTalkSession,
} from "@/lib/dingtalk-login";

const authCodePattern = /^[^\s\p{C}]{1,1024}$/u;

async function loginCallback(request: NextRequest, state: string) {
  const params = request.nextUrl.searchParams;
  const clearState = (response: ReturnType<typeof dingTalkLoginRedirect>) => setDingTalkLoginCookie(response, DINGTALK_LOGIN_COOKIE, "", 0);
  let returnTo: string | undefined;
  const finish = (status: Parameters<typeof dingTalkLoginRedirect>[1]) => clearState(dingTalkLoginRedirect("/login", status, returnTo));
  if (params.getAll("state").length !== 1) return dingTalkLoginRedirect("/login", "invalid");

  try {
    const authorization = await consumeDingTalkAuthorization(state, request.cookies.get(dingTalkLoginCookieName(DINGTALK_LOGIN_COOKIE))?.value);
    if (!authorization) return dingTalkLoginRedirect("/login", "invalid");
    returnTo = authorization.return_to;
    if (await getDingTalkLoginClientId() !== authorization.client_id) return finish("unavailable");
    if (params.has("error") || params.has("errorCode")) return finish("cancelled");
    const codes = params.getAll("authCode");
    if (codes.length !== 1 || !authCodePattern.test(codes[0])) return finish("invalid");

    const current = await getCurrentUser({ allowMustChangePassword: true });
    if (current) return clearState(dingTalkLoginRedirect(current.mustChangePassword ? "/change-password" : new URL(returnTo)));

    const identity = await exchangeDingTalkIdentity(codes[0], fetch, authorization.client_id);
    if (await getDingTalkLoginClientId() !== authorization.client_id) return finish("unavailable");
    const user = await findDingTalkLoginUser(identity.dingUnionId);
    if (!user) {
      const token = await saveDingTalkOnboarding(identity, authorization.client_id, returnTo);
      const response = clearState(dingTalkLoginRedirect(DINGTALK_COMPLETE_PATH));
      return setDingTalkLoginCookie(response, DINGTALK_ONBOARDING_COOKIE, token, DINGTALK_ONBOARDING_AGE);
    }
    const allowed = user.status === "active" && !user.must_change_password;
    await logDingTalkLogin(request, user, allowed);
    if (user.status !== "active") return finish("disabled");
    if (user.must_change_password) return finish("password_required");
    return setDingTalkSession(clearState(dingTalkLoginRedirect(new URL(returnTo))), user);
  } catch (error) {
    return finish(error instanceof DingTalkError && !error.retryable ? "denied" : "failed");
  }
}

export async function GET(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, false)) {
    return Response.json({ message: "请求来源校验失败" }, { status: 403 });
  }
  const params = request.nextUrl.searchParams;
  const state = params.getAll("state").find((value) => value.startsWith(DINGTALK_LOGIN_STATE_PREFIX));
  if (state) return loginCallback(request, state);
  if (!params.has("state") && request.cookies.has(dingTalkLoginCookieName(DINGTALK_LOGIN_COOKIE))) {
    return setDingTalkLoginCookie(dingTalkLoginRedirect("/login", "invalid"), DINGTALK_LOGIN_COOKIE, "", 0);
  }

  const identity = await getDingTalkBindingSession(request);
  if (!identity) return setDingTalkStateCookie(dingTalkRedirect(request, "/login"), "", true);
  const cookie = request.cookies.get(DINGTALK_STATE_COOKIE)?.value;
  if (params.getAll("state").length !== 1 || !verifyDingTalkState(cookie, params.get("state"), identity.userId, identity.session)) {
    return dingTalkRedirect(request, "/profile", "invalid");
  }

  function finish(status: Parameters<typeof dingTalkRedirect>[2]) {
    return setDingTalkStateCookie(dingTalkRedirect(request, "/profile", status), "", true);
  }

  if (!await isDingTalkBindingAvailable()) return finish("unavailable");
  const codes = params.getAll("authCode");
  if (params.has("error") || params.has("errorCode")) return finish("cancelled");
  if (codes.length !== 1 || !authCodePattern.test(codes[0])) return finish("invalid");

  try {
    const dingIdentity = await exchangeDingTalkIdentity(codes[0]);
    return finish(await bindDingTalkIdentity(identity.userId, dingIdentity));
  } catch (error) {
    return finish(error instanceof DingTalkError && !error.retryable ? "denied" : "failed");
  }
}
