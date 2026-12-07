import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDingTalkAuthorizationUrl, DingTalkError, exchangeDingTalkIdentity, isDingTalkConfigured, sendDingTalkLink, sendDingTalkUpdate } from "@/lib/dingtalk";
import { createDingTalkState, verifyDingTalkState } from "@/lib/dingtalk-binding";
import { loadDingTalkCredentials } from "@/lib/dingtalk-config";

vi.mock("@/lib/dingtalk-config", () => ({ loadDingTalkCredentials: vi.fn() }));

beforeEach(() => {
  vi.mocked(loadDingTalkCredentials).mockResolvedValue({ clientId: "ding_app", clientSecret: "example_secret", agentId: "123456789", loginEnabled: false });
  vi.stubEnv("MANAGE_URL", "https://example.com/manage/");
  vi.stubEnv("SESSION_SIGNING_SECRET", "test_only_session_key_00000000000000000000");
});

afterEach(() => vi.unstubAllEnvs());

describe("钉钉接口", () => {
  it("生成企业应用授权网址和带管理端前缀的回调", async () => {
    await expect(isDingTalkConfigured()).resolves.toBe(true);
    const url = await createDingTalkAuthorizationUrl("example_state");
    expect(url.origin + url.pathname).toBe("https://login.dingtalk.com/oauth2/auth");
    expect(url.searchParams.get("client_id")).toBe("ding_app");
    expect(url.searchParams.get("redirect_uri")).toBe("https://example.com/manage/api/dingtalk/callback");
    expect(url.searchParams.get("state")).toBe("example_state");
    expect(url.href).not.toContain("example_secret");
  });

  it("拒绝非本机的 HTTP 管理地址", async () => {
    vi.stubEnv("MANAGE_URL", "http://another.example.com/manage");
    await expect(isDingTalkConfigured()).resolves.toBe(false);
  });

  it("允许本机生产构建使用钉钉回环地址进行调试", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MANAGE_URL", "http://127.0.0.1:3200/manage");
    expect((await createDingTalkAuthorizationUrl("example_state")).searchParams.get("redirect_uri"))
      .toBe("http://127.0.0.1:3200/manage/api/dingtalk/callback");
  });

  it("只接受应用通讯录中的企业内部成员", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "member_access", refreshToken: "member_refresh", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ nick: "小丁", unionId: "my_unionid", openId: "my_openid" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, result: { contact_type: 0, userid: "internal_user" } }));

    await expect(exchangeDingTalkIdentity("oauth-code", request)).resolves.toEqual({
      dingUserId: "internal_user", dingUnionId: "my_unionid", displayName: "小丁",
    });
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.dingtalk.com/v1.0/oauth2/userAccessToken",
      "https://api.dingtalk.com/v1.0/contact/users/me",
      "https://api.dingtalk.com/v1.0/oauth2/accessToken",
      "https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token=app_access",
    ]);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
      clientId: "ding_app", clientSecret: "example_secret", code: "oauth-code", grantType: "authorization_code",
    });
    expect(new Headers(request.mock.calls[1][1]?.headers).get("x-acs-dingtalk-access-token")).toBe("member_access");
    expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({ unionid: "my_unionid" });
  });

  it("接受钉钉文档中的字符串状态码和返回的手机号", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "user_access" }))
      .mockResolvedValueOnce(Response.json({ nick: "小丁", unionId: "my_unionid", mobile: "13800000000" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: "0", result: { contact_type: "0", userid: "internal_user" } }));
    await expect(exchangeDingTalkIdentity("code", request)).resolves.toMatchObject({ mobile: "13800000000" });
  });

  it.each([1, "1", undefined])("拒绝联系人类型为 %s 的身份", async (contact_type) => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "user_access" }))
      .mockResolvedValueOnce(Response.json({ nick: "小丁", unionId: "my_unionid" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, result: { contact_type, userid: "external_user" } }));

    await expect(exchangeDingTalkIdentity("code", request)).rejects.toMatchObject({ retryable: false });
  });

  it("以企业应用身份把带版本号的工作通知发送给单个绑定用户", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, task_id: 1852 }));
    const url = "https://example.com/manage/projects/9/versions?version=2";

    await sendDingTalkUpdate("target_user", { projectName: "订单原型", version: 2, url }, request);
    expect(request.mock.calls[1][0].toString()).toBe("https://oapi.dingtalk.com/topapi/message/corpconversation/asyncsend_v2?access_token=app_access");
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
      agent_id: 123456789, userid_list: "target_user", to_all_user: false,
      msg: { msgtype: "action_card", action_card: {
        title: "关注的原型已更新",
        markdown: expect.stringContaining("「订单原型」已发布 V2"),
        single_title: "查看详情",
        single_url: url,
      } },
    });
  });

  it("文档通知把名称作为卡片正文文本并保留文档链接", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, task_id: 1852 }));
    const url = "https://example.com/manage/projects/9/documents?document=12";

    await sendDingTalkLink("target_user", {
      title: "关注的文档已更新",
      text: "小丁 发布了文档版本「[需求](目标)」 V2。",
      url,
    }, request);

    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).msg).toEqual({
      msgtype: "action_card",
      action_card: {
        title: "关注的文档已更新",
        markdown: "小丁 发布了文档版本「\\[需求\\]\\(目标\\)」 V2。",
        single_title: "查看详情",
        single_url: url,
      },
    });
  });

  it("允许工作通知在最后一次授权核验后发送", async () => {
    const fetchToken = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }));
    const guardAndSend = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ errcode: 0, task_id: 1852 }));

    await sendDingTalkUpdate("target_user", {
      projectName: "订单", version: 2, url: "https://example.com/manage/projects/9/versions",
    }, guardAndSend, fetchToken);

    expect(fetchToken).toHaveBeenCalledExactlyOnceWith("https://api.dingtalk.com/v1.0/oauth2/accessToken", expect.any(Object));
    expect(guardAndSend).toHaveBeenCalledExactlyOnceWith(
      new URL("https://oapi.dingtalk.com/topapi/message/corpconversation/asyncsend_v2?access_token=app_access"),
      expect.any(Object),
    );
  });

  it("长名称的通知保留版本号与按钮文案", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, task_id: 1852 }));

    await sendDingTalkUpdate("target_user", {
      projectName: "订".repeat(200), version: 2, url: "https://example.com/manage/projects/9/versions",
    }, request);
    const { markdown, single_title: button } = JSON.parse(String(request.mock.calls[1][1]?.body)).msg.action_card;
    expect(Array.from(markdown).length).toBeLessThanOrEqual(100);
    expect(markdown).toContain("V2");
    expect(button).toBe("查看详情");
  });

  it("钉钉未返回发送任务编号时报告失败", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "app_access", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0 }));

    await expect(sendDingTalkUpdate("target_user", {
      projectName: "订单", version: 2, url: "https://example.com/manage/projects/9/versions",
    }, request)).rejects.toMatchObject({ retryable: true });
  });

  it.each([429, 503, 403])("按 HTTP %s 分类通知失败并隐藏响应数据", async (status) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("example_secret", { status }));
    const error = await sendDingTalkUpdate("target_user", {
      projectName: "测试", version: 2, url: "https://example.com/manage/projects/9/versions",
    }, request).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(DingTalkError);
    expect(error).toMatchObject({ retryable: status !== 403 });
    expect(String(error)).not.toContain("example_secret");
  });

  it("拒绝被拼接的收件人和非网页通知链接", async () => {
    const request = vi.fn<typeof fetch>();
    await expect(sendDingTalkUpdate("user,other", {
      projectName: "测试", version: 2, url: "https://example.com/manage/projects/9/versions",
    }, request)).rejects.toMatchObject({ retryable: false });
    await expect(sendDingTalkUpdate("user", {
      projectName: "测试", version: 2, url: "javascript:alert(1)",
    }, request)).rejects.toMatchObject({ retryable: false });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("绑定状态", () => {
  it("将短期授权意图绑定到当前用户、会话和状态 cookie", () => {
    const now = 1_700_000_000_000;
    const { state, cookie } = createDingTalkState("user-a", "session-a", now);
    expect(verifyDingTalkState(cookie, state, "user-a", "session-a", now)).toBe(true);
    expect(verifyDingTalkState(cookie, state, "user-b", "session-a", now)).toBe(false);
    expect(verifyDingTalkState(cookie, state, "user-a", "session-b", now)).toBe(false);
    expect(verifyDingTalkState(cookie, state + "bad", "user-a", "session-a", now)).toBe(false);
    expect(verifyDingTalkState(undefined, state, "user-a", "session-a", now)).toBe(false);
    expect(verifyDingTalkState(cookie, state, "user-a", "session-a", now + 600_000)).toBe(false);
  });
});
