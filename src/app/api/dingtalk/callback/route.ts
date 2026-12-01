import type { NextRequest } from "next/server";
import { DingTalkError, exchangeDingTalkIdentity } from "@/lib/dingtalk";
import {
  bindDingTalkIdentity, DINGTALK_STATE_COOKIE, dingTalkRedirect, getDingTalkBindingSession,
  isDingTalkBindingAvailable, isDingTalkRequestAllowed, setDingTalkStateCookie, verifyDingTalkState,
} from "@/lib/dingtalk-binding";

export async function GET(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, false)) {
    return Response.json({ message: "请求来源校验失败" }, { status: 403 });
  }
  const identity = await getDingTalkBindingSession(request);
  if (!identity) return setDingTalkStateCookie(dingTalkRedirect(request, "/login"), "", true);
  if (!isDingTalkBindingAvailable()) return setDingTalkStateCookie(dingTalkRedirect(request, "/profile", "unavailable"), "", true);

  const params = request.nextUrl.searchParams;
  const cookie = request.cookies.get(DINGTALK_STATE_COOKIE)?.value;
  if (params.getAll("state").length !== 1 || !verifyDingTalkState(cookie, params.get("state"), identity.userId, identity.session)) {
    return dingTalkRedirect(request, "/profile", "invalid");
  }

  function finish(status: Parameters<typeof dingTalkRedirect>[2]) {
    return setDingTalkStateCookie(dingTalkRedirect(request, "/profile", status), "", true);
  }

  const codes = params.getAll("authCode");
  if (params.has("error") || params.has("errorCode")) return finish("cancelled");
  if (codes.length !== 1 || !/^[^\s\p{C}]{1,1024}$/u.test(codes[0])) return finish("invalid");

  try {
    const dingIdentity = await exchangeDingTalkIdentity(codes[0]);
    return finish(await bindDingTalkIdentity(identity.userId, dingIdentity));
  } catch (error) {
    return finish(error instanceof DingTalkError && !error.retryable ? "denied" : "failed");
  }
}
