import { expect, test } from "@playwright/test";

test("个人资料展示钉钉通知并隐藏邮件通知", async ({ page }) => {
  const login = await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  });
  expect(login.ok(), await login.text()).toBeTruthy();

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "个人资料" })).toBeVisible();
  await expect(page.getByRole("region", { name: "钉钉通知" })).toBeVisible();
  await expect(page.getByRole("region", { name: "邮件通知" })).toHaveCount(0);
});
