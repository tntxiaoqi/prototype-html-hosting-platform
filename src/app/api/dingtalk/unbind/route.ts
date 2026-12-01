import type { NextRequest } from "next/server";
import { dingTalkRedirect, getDingTalkBindingSession, isDingTalkRequestAllowed, setDingTalkStateCookie, unbindDingTalkIdentity } from "@/lib/dingtalk-binding";
import { isDemoMode } from "@/lib/env";

export async function POST(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, true)) {
    return Response.json({ message: "请求来源校验失败" }, { status: 403 });
  }
  const identity = await getDingTalkBindingSession(request);
  if (!identity) return dingTalkRedirect(request, "/login");
  if (isDemoMode) return dingTalkRedirect(request, "/profile", "unavailable");

  try {
    await unbindDingTalkIdentity(identity.userId);
    return setDingTalkStateCookie(dingTalkRedirect(request, "/profile", "unbound"), "", true);
  } catch {
    return dingTalkRedirect(request, "/profile", "failed");
  }
}
