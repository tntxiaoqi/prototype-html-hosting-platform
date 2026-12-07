import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getDingTalkLoginClientId } from "@/lib/dingtalk";
import { isDingTalkRequestAllowed } from "@/lib/dingtalk-binding";
import {
  createDingTalkAccount, DINGTALK_ONBOARDING_COOKIE, dingTalkLoginCookieName, dingTalkLoginJson, dingTalkLoginMessages,
  DingTalkOnboardingError, setDingTalkLoginCookie, setDingTalkSession,
} from "@/lib/dingtalk-login";
import { readRequestJson } from "@/lib/request-json";

const schema = z.object({
  name: z.string().trim().min(1, "请输入用户名").max(20, "用户名最多 20 个字符")
    .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value), "用户名包含无效字符"),
  departmentId: z.uuid("请选择部门"),
  mobile: z.string().trim().max(24, "请输入有效的手机号").optional(),
});

export async function POST(request: NextRequest) {
  if (!isDingTalkRequestAllowed(request, true)) return dingTalkLoginJson({ message: "请求来源校验失败" }, 403);

  try {
    const clientId = await getDingTalkLoginClientId();
    if (!clientId) return dingTalkLoginJson({ message: dingTalkLoginMessages.unavailable }, 403);
    if (await getCurrentUser({ allowMustChangePassword: true })) {
      return dingTalkLoginJson({ message: "你已登录平台，请在个人中心绑定钉钉。" }, 409);
    }

    const input = schema.safeParse(await readRequestJson(request));
    if (!input.success) return dingTalkLoginJson({ message: input.error.issues[0].message }, 400);
    const token = request.cookies.get(dingTalkLoginCookieName(DINGTALK_ONBOARDING_COOKIE))?.value;
    const result = await createDingTalkAccount(request, token, clientId, input.data);
    if (!result) {
      return setDingTalkLoginCookie(dingTalkLoginJson({ message: dingTalkLoginMessages.invalid }, 410), DINGTALK_ONBOARDING_COOKIE, "", 0);
    }

    const response = await setDingTalkSession(dingTalkLoginJson({ next: result.returnTo }), result.user);
    return setDingTalkLoginCookie(response, DINGTALK_ONBOARDING_COOKIE, "", 0);
  } catch (error) {
    if (error instanceof DingTalkOnboardingError) {
      if (error.reason === "department") return dingTalkLoginJson({ message: "所选部门已失效，请重新选择。" }, 400);
      if (error.reason === "mobile") return dingTalkLoginJson({ message: "请输入有效的手机号，或留空。" }, 400);
      const response = dingTalkLoginJson({ message: "该钉钉账号已绑定，请返回登录页重新扫码。" }, 409);
      return setDingTalkLoginCookie(response, DINGTALK_ONBOARDING_COOKIE, "", 0);
    }
    return dingTalkLoginJson({ message: "暂时无法创建账号，请稍后重试。" }, 500);
  }
}
