import { expect, test } from "@playwright/test";

test("超级管理员可从系统管理选择 Codex 或 DeepSeek", async ({ page, request }) => {
  await request.post("/api/test/reset");
  await page.goto("/login");
  await page.getByLabel("账号").fill("admin");
  await page.locator('input[name="password"]').fill("Prototype@123");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByRole("link", { name: "系统配置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "AI 助手配置" })).toBeVisible();
  const provider = page.getByLabel("AI 服务商");
  const model = page.getByLabel("模型", { exact: true });
  await expect(provider).toHaveValue("deepseek");
  await expect(model).toHaveValue("deepseek-flash");
  await model.selectOption("deepseek-v4-pro");
  await expect(model).toHaveValue("deepseek-v4-pro");
  await provider.selectOption("codex");
  await expect(page.getByLabel("OpenAI API Key", { exact: true })).toHaveValue("");
  await expect(model).toHaveValue("gpt-6-sol");
  await model.selectOption("gpt-6.2-sol");
  await expect(model).toHaveValue("gpt-6.2-sol");
  await page.goto("/admin/deepseek");
  await expect(page).toHaveURL("/admin/system-settings");
  await expect(page.getByText("当前为演示模式", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "钉钉配置" }).click();
  await expect(page.getByRole("heading", { name: "钉钉配置" })).toBeVisible();
  await expect(page.getByLabel("Client Secret")).toHaveValue("");
  await expect(page.getByRole("button", { name: "保存配置" })).toBeDisabled();
});

test("部门管理员无法使用 AI 助手配置接口", async ({ request }) => {
  await request.post("/api/test/reset");
  expect((await request.post("/api/auth/login", {
    data: { account: "designer01", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const endpoint = "/api/admin/ai-assistant";
  for (const method of ["POST", "PUT"]) {
    expect((await request.fetch(endpoint, { method, data: { provider: "codex", apiKey: "test-key" } })).status()).toBe(403);
  }
});
