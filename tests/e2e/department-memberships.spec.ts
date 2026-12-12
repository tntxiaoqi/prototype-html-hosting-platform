import { expect, test } from "@playwright/test";

test("组织管理可为人员增删额外部门并即时更新原型与文档权限", async ({ page, playwright, baseURL }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const member = await playwright.request.newContext({ baseURL });
  try {
    expect((await member.post("/api/auth/login", {
      data: { account: "product01", password: "Prototype@123" },
    })).ok()).toBeTruthy();
    const documentEndpoint = "/api/projects/project-4/documents";
    const privatePrototype = "/project/B8vr6Sa0/";
    expect((await member.get(documentEndpoint)).status()).toBe(404);
    expect((await member.get(privatePrototype)).status()).toBe(403);

    await page.goto("/admin/organization");
    const user = page.getByRole("row").filter({ hasText: "product01" });
    await user.getByTitle("人员设置").click();
    await page.getByText("选择部门", { exact: true }).click();
    await page.getByRole("checkbox", { name: "数据产品组" }).check();
    await page.getByRole("button", { name: "保存" }).click();
    await expect(user.getByText(/协作产品组.*数据产品组/)).toBeVisible();
    expect((await member.get(documentEndpoint)).ok()).toBeTruthy();
    expect((await member.get(privatePrototype)).ok()).toBeTruthy();
    const document = await member.post(documentEndpoint, { data: { name: "需求.md", markdown: "# 新部门" } });
    expect(document.ok(), await document.text()).toBeTruthy();

    await user.getByTitle("人员设置").click();
    await page.getByText("选择部门 · 1", { exact: true }).click();
    await page.getByRole("checkbox", { name: "数据产品组" }).uncheck();
    await page.getByRole("button", { name: "保存" }).click();
    await expect(user.getByText("协作产品组", { exact: true })).toBeVisible();
    expect((await member.get(documentEndpoint)).status()).toBe(404);
  } finally {
    await member.dispose();
  }
});

test("管理人员新增多部门用户时验证部门存在且管理员只能分配权限范围内的部门", async ({ request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  const endpoint = "/api/admin/users";
  const input = {
    account: "multiuser",
    name: "多部门用户",
    role: "user",
    status: "active",
    departmentId: "dept-commerce",
  };
  expect((await request.post("/api/auth/login", {
    data: { account: "designer01", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  expect((await request.post(endpoint, { data: { ...input, departmentIds: ["dept-commerce", "dept-data"] } })).status()).toBe(403);
  expect((await request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  expect((await request.post(endpoint, { data: { ...input, departmentIds: ["missing-department"] } })).status()).toBe(400);
  const created = await request.post(endpoint, {
    data: { ...input, departmentIds: ["dept-data", "dept-commerce", "dept-data"] },
  });
  expect(created.status(), await created.text()).toBe(201);
  expect(await created.json()).toMatchObject({
    user: {
      departmentId: "dept-commerce",
      departmentName: "商业产品组",
      departmentIds: ["dept-commerce", "dept-data"],
      departmentNames: ["商业产品组", "数据产品组"],
    },
  });
});

test("管理员可查看额外部门的原型，管理操作仍限于原有范围", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const membership = await page.request.patch("/api/admin/users/user-design", {
    data: { departmentIds: ["dept-data"] },
  });
  expect(membership.ok(), await membership.text()).toBeTruthy();
  expect((await page.request.patch("/api/admin/users/user-product", {
    data: { departmentId: "dept-commerce", departmentIds: ["dept-commerce", "dept-data"] },
  })).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "designer01", password: "Prototype@123" },
  })).ok()).toBeTruthy();

  await page.goto("/admin/projects");
  const secondary = page.getByRole("article").filter({ hasText: "数据分析驾驶舱" });
  const primary = page.getByRole("article").filter({ hasText: "商品运营管理台" });
  await expect(secondary.getByRole("link", { name: "文档" })).toBeVisible();
  await expect(primary.getByRole("button", { name: "编辑" })).toBeVisible();
  await secondary.getByRole("button", { name: "编辑", exact: true }).click();
  const tagEditor = page.getByRole("dialog", { name: "编辑标签" });
  await expect(tagEditor.getByRole("searchbox", { name: "搜索或添加标签" })).toBeVisible();
  await expect(tagEditor.getByText("名称", { exact: true })).toHaveCount(0);
  await tagEditor.getByRole("button", { name: "取消" }).click();
  const rename = await page.request.patch("/api/projects/project-4", { data: { name: "不能改名" } });
  expect(rename.status()).toBe(404);
  const manageUser = await page.request.patch("/api/admin/users/user-data", { data: { name: "不能改名" } });
  expect(manageUser.status()).toBe(404);
  const crossDepartmentUser = "/api/admin/users/user-product";
  expect((await page.request.patch(crossDepartmentUser, { data: { status: "disabled" } })).status()).toBe(404);
  expect((await page.request.post(crossDepartmentUser + "/reset-password", { data: {} })).status()).toBe(404);
  await page.goto("/admin/organization");
  const row = page.getByRole("row").filter({ hasText: "product01" });
  await expect(row).toBeVisible();
  await expect(row.getByTitle("人员设置")).toHaveCount(0);
});
