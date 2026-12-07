import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createDingTalkAuthorizationUrl, getDingTalkLoginClientId } from "@/lib/dingtalk";
import { isDingTalkRequestAllowed } from "@/lib/dingtalk-binding";
import {
  DINGTALK_AUTHORIZATION_AGE, DINGTALK_LOGIN_COOKIE, DINGTALK_LOGIN_STATE_PREFIX, DINGTALK_ONBOARDING_COOKIE,
  dingTalkLoginCookieName, dingTalkLoginJson, dingTalkLoginRedirect, dingTalkLoginReturnTo, newDingTalkNonce, saveDingTalkAuthorization,
  setDingTalkLoginCookie,
} from "@/lib/dingtalk-login";

export async function POST(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, true)) return dingTalkLoginJson({ message: "请求来源校验失败" }, 403);
  try {
    const form = await request.formData();
    const returnTo = form.get("returnTo");
    const destination = dingTalkLoginReturnTo(typeof returnTo === "string" ? returnTo : undefined);
    const user = await getCurrentUser({ allowMustChangePassword: true });
    if (user) return dingTalkLoginRedirect(user.mustChangePassword ? "/change-password" : new URL(destination));

    const clientId = await getDingTalkLoginClientId();
    if (!clientId) return dingTalkLoginRedirect("/login", "unavailable");
    const state = DINGTALK_LOGIN_STATE_PREFIX + newDingTalkNonce();
    const browser = newDingTalkNonce();
    const url = await createDingTalkAuthorizationUrl(state, clientId);
    await saveDingTalkAuthorization(state, browser, clientId, destination);
    const response = dingTalkLoginRedirect(url);
    if (request.cookies.has(dingTalkLoginCookieName(DINGTALK_ONBOARDING_COOKIE))) {
      setDingTalkLoginCookie(response, DINGTALK_ONBOARDING_COOKIE, "", 0);
    }
    return setDingTalkLoginCookie(response, DINGTALK_LOGIN_COOKIE, browser, DINGTALK_AUTHORIZATION_AGE);
  } catch {
    return dingTalkLoginRedirect("/login", "failed");
  }
}
