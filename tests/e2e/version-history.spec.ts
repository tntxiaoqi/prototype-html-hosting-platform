import { expect, test, type Page } from "@playwright/test";
import type { ProjectVersionHistory } from "../../src/lib/version-history-types";

async function login(page: Page, account: string) {
  const result = await page.request.post("/api/auth/login", {
    data: { account, password: "Prototype@123" },
  });
  expect(result.ok()).toBeTruthy();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
});

test("证据不完整时不把空报告显示为没有变更", async ({ page }) => {
  await login(page, "admin");
  await page.route("**/api/projects/project-1/versions", (route) => route.fulfill({ json: {
    projectName: "客户协作工作台", canManage: true, analysisEnabled: true, analysisAvailable: true, analysisProvider: "deepseek",
    versions: [{ version: 2, uploadedAt: "2026-11-20T01:00:00.000Z", uploadedBy: "演示管理员", status: "completed",
      viewerUrl: "/version-viewer/project-1/2/", error: null, report: { rows: [], needsVerification: true } }],
  } satisfies ProjectVersionHistory }));
  await page.goto("/projects/project-1/versions?version=2");
  await expect(page.getByText("证据有限，需人工核对。", { exact: true })).toBeVisible();
  await expect(page.getByText("未发现可报告的变更。", { exact: true })).toHaveCount(0);
});

test("历史列表区分开发版本和最新上传版本", async ({ page }) => {
  await login(page, "admin");
  await page.route("**/api/projects/project-1/versions", (route) => route.fulfill({ json: {
    projectName: "客户协作工作台",
    canManage: true,
    analysisEnabled: false,
    analysisAvailable: true,
    analysisProvider: "deepseek",
    versions: [
      { version: 2, uploadedAt: "2026-11-20T01:00:00.000Z", uploadedBy: "演示管理员", status: "completed", viewerUrl: "/version-viewer/project-1/2/", report: null, error: null },
      { version: 1, uploadedAt: "2026-11-19T01:00:00.000Z", uploadedBy: "产品经理", status: "initial", viewerUrl: "/version-viewer/project-1/1/", report: null, error: null },
    ],
    lockState: {
      projectId: "project-1",
      currentVersion: 2,
      lockedVersion: 1,
      effectiveVersion: 1,
      responsibles: [{ id: "user-product", name: "产品经理", account: "product01", departmentId: "dept-product", departmentName: "产品中心" }],
      pendingRequest: null,
      myConfirmation: null,
    },
  } }));
  await page.goto("/projects/project-1/versions");
  await expect(page.getByRole("button", { name: "查看 V1 报告，开发版本" })).toBeVisible();
  await expect(page.getByRole("button", { name: "查看 V2 报告，当前版本" })).toBeVisible();
  await expect(page.getByText("开发版本", { exact: true })).toBeVisible();
  await expect(page.getByText("当前版本", { exact: true })).toBeVisible();
});

test("manager opens each version and retries an analysis from either workspace", async ({ page }) => {
  await login(page, "admin");
  const projectName = "客户协作工作台";
  const history: ProjectVersionHistory = {
    projectName,
    canManage: true,
    analysisEnabled: false,
    analysisAvailable: true,
    analysisProvider: "codex",
    versions: [
      {
        version: 2,
        uploadedAt: "2026-11-20T01:00:00.000Z",
        uploadedBy: "演示管理员",
        viewerUrl: "/version-viewer/project-1/2/",
        status: "failed",
        report: null,
        error: "连接超时",
      },
      {
        version: 1,
        uploadedAt: "2026-11-19T01:00:00.000Z",
        uploadedBy: "产品经理",
        viewerUrl: "/version-viewer/project-1/1/",
        status: "initial",
        report: null,
        error: null,
      },
    ],
  };
  await page.route("**/api/projects/project-1/versions", async (route) => {
    if (route.request().method() === "PATCH") {
      const payload = route.request().postDataJSON();
      expect(payload).toEqual({ analysisEnabled: true, provider: "codex" });
      history.analysisEnabled = payload.analysisEnabled;
    } else if (history.versions[0].status === "queued") {
      history.versions[0].status = "completed";
      history.versions[0].error = null;
      history.versions[0].report = {
        needsVerification: true,
        rows: [{
          page: "首页",
          changeType: "交互调整",
          before: "保存草稿",
          after: "提交申请",
          verification: "确认提交后的反馈",
          evidence: ["按钮文案已更新"],
        }],
      };
    }
    await route.fulfill({ json: history });
  });
  await page.route("**/api/projects/project-1/versions/2/retry", async (route) => {
    expect(route.request().method()).toBe("POST");
    history.versions[0].status = "queued";
    await route.fulfill({ json: history });
  });

  await page.goto("/projects");
  const card = page.locator(".prototype-card").filter({ hasText: projectName });
  const cardHistoryLink = card.getByRole("link", { name: "版本历史" });
  await cardHistoryLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/projects/project-1/versions");
  expect(page.context().pages()).toHaveLength(1);
  await expect(page.getByRole("heading", { name: projectName, exact: true })).toBeVisible();
  await expect(page.getByText("当前版本", { exact: true })).toBeVisible();
  const versionChoices = page.getByRole("button", { name: /查看 V\d+ 报告/ });
  await expect(versionChoices.first()).toHaveAccessibleName("查看 V2 报告，当前版本");
  await expect(page.getByRole("link", { name: "预览 V2" })).toHaveAttribute("href", "/version-viewer/project-1/2/");
  await expect(page.getByRole("link", { name: "预览 V1" })).toHaveAttribute("href", "/version-viewer/project-1/1/");
  await page.getByRole("combobox", { name: "版本排序" }).selectOption("oldest");
  await expect(versionChoices.first()).toHaveAccessibleName("查看 V1 报告");
  await versionChoices.first().click();
  await expect(page.getByRole("heading", { name: "V1 变更报告" })).toBeVisible();
  await versionChoices.last().click();
  await expect(page.getByText("连接超时")).toBeVisible();

  const analysisSwitch = page.getByRole("switch", { name: "启用 AI 变更分析" });
  await expect(analysisSwitch).toHaveAccessibleDescription(/界面.*文案.*交互.*说明.*Codex/);
  await analysisSwitch.click();
  await expect(analysisSwitch).toBeChecked();
  await page.getByRole("button", { name: "重新分析" }).click();
  await expect(page.getByRole("status")).toHaveText(/排队/);
  const report = page.getByRole("table", { name: "变更明细" });
  await expect(page.getByText("V1 → V2")).toBeVisible();
  await expect(report.getByRole("cell", { name: "提交申请", exact: true })).toBeVisible();
  await expect(report.getByText("按钮文案已更新")).toBeVisible();
  await expect(page.getByRole("button", { name: "重新分析" })).toBeVisible();

  await page.goto("/projects/project-1/versions?version=1");
  await expect(page.getByRole("heading", { name: "V1 变更报告" })).toBeVisible();

  await page.goto("/admin/projects");
  await expect(page.locator(".prototype-card").filter({ hasText: projectName }).getByRole("link", { name: "版本历史" })).toBeVisible();
  await page.getByTitle("列表视图").click();
  await page.getByRole("row").filter({ hasText: projectName }).getByRole("link", { name: "版本历史" }).click();
  await expect(page).toHaveURL("/admin/projects/project-1/versions");
  await expect(page.getByRole("link", { name: "返回部门原型" })).toHaveAttribute("href", "/admin/projects");
  await page.goto("/projects");
  await page.getByTitle("列表视图").click();
  await expect(page.getByRole("row").filter({ hasText: projectName }).getByRole("link", { name: "版本历史" })).toHaveAttribute("href", "/projects/project-1/versions");
});

test("department viewers can read version history without analysis settings", async ({ page }) => {
  await login(page, "product01");
  await page.goto("/admin/projects");
  const card = page.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await expect(card.getByRole("link", { name: "版本历史" })).toBeVisible();
  await page.getByTitle("列表视图").click();
  await page.getByRole("link", { name: "版本历史" }).first().click();
  await expect(page.getByRole("heading", { name: "V1 变更报告" })).toBeVisible();
  await expect(page.getByRole("link", { name: "预览 V1" })).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "预览 V1" }).click();
  const preview = await popup;
  await expect(preview).toHaveURL(/\/version-viewer\/project-3\/1\/$/);
  await expect(preview.getByText("内容发布协作平台", { exact: true }).first()).toBeVisible();
});
