import type { NextRequest } from "next/server";
import { createDingTalkAuthorizationUrl } from "@/lib/dingtalk";
import {
  createDingTalkState, dingTalkRedirect, getDingTalkBindingSession,
  isDingTalkBindingAvailable, isDingTalkRequestAllowed, privateRedirect, setDingTalkStateCookie,
} from "@/lib/dingtalk-binding";

export async function POST(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, true)) {
    return Response.json({ message: "请求来源校验失败" }, { status: 403 });
  }
  const identity = await getDingTalkBindingSession(request);
  if (!identity) return dingTalkRedirect(request, "/login");
  if (!isDingTalkBindingAvailable()) return dingTalkRedirect(request, "/profile", "unavailable");

  const { state, cookie } = createDingTalkState(identity.userId, identity.session);
  return setDingTalkStateCookie(privateRedirect(createDingTalkAuthorizationUrl(state)), cookie);
}
