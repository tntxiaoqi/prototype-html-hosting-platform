import type { NextRequest } from "next/server";
import { createDingTalkAuthorizationUrl, DingTalkError } from "@/lib/dingtalk";
import { isDemoMode } from "@/lib/env";
import {
  createDingTalkState, dingTalkRedirect, getDingTalkBindingSession,
  isDingTalkRequestAllowed, privateRedirect, setDingTalkStateCookie,
} from "@/lib/dingtalk-binding";

export async function POST(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, true)) {
    return Response.json({ message: "请求来源校验失败" }, { status: 403 });
  }
  const identity = await getDingTalkBindingSession(request);
  if (!identity) return dingTalkRedirect(request, "/login");
  if (isDemoMode) return dingTalkRedirect(request, "/profile", "unavailable");
  try {
    const { state, cookie } = createDingTalkState(identity.userId, identity.session);
    return setDingTalkStateCookie(privateRedirect(await createDingTalkAuthorizationUrl(state)), cookie);
  } catch (error) {
    return dingTalkRedirect(request, "/profile", error instanceof DingTalkError ? "unavailable" : "failed");
  }
}
