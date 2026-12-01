import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storedFileAbsolutePath } from "@/lib/file-storage";
import { generateVersionReport, testAiAssistantConnection, VersionAnalysisError } from "@/lib/version-analysis";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function writeSnapshotFiles(files: Record<string, string>) {
  const prefix = storedFileAbsolutePath("analysis-test-");
  await mkdir(path.dirname(prefix), { recursive: true });
  const directory = await mkdtemp(prefix);
  directories.push(directory);
  for (const [name, contents] of Object.entries(files)) {
    const destination = path.join(directory, name);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  return path.basename(directory);
}

function providerResponse(content: unknown, finishReason = "stop") {
  return Response.json({
    id: "completion_example",
    object: "chat.completion",
    created: 1793084907,
    model: "deepseek-flash",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finishReason }],
    usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
  });
}

function reportContent(id: string) {
  return JSON.stringify({
    rows: [{ page: "欢迎页", changeType: "表单", before: "手机号可选", after: "手机号必填", verification: "留空并提交", evidence: [id] }],
    needsVerification: false,
  });
}

async function writeTitleVersions() {
  const before = await writeSnapshotFiles({ "index.html": "<title>旧标题</title>" });
  const after = await writeSnapshotFiles({ "index.html": "<title>新标题</title>" });
  return [`${before}/index.html`, `${after}/index.html`] as const;
}

describe("AI 助手连接测试", () => {
  it("DeepSeek 连接测试接受模型的正常文本回复", async () => {
    const request = vi.fn<typeof fetch>(async () => providerResponse("OK"));

    await expect(testAiAssistantConnection("deepseek", "test-key", request)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledExactlyOnceWith("https://api.deepseek.com/chat/completions", expect.objectContaining({
      body: expect.any(String),
    }));
    const body = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ model: "deepseek-flash", response_format: { type: "text" } });
  });

  it("DeepSeek 连接测试拒绝空白响应和无效的认证", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(providerResponse("   "))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));

    await expect(testAiAssistantConnection("deepseek", "test-key", request)).rejects.toMatchObject({ retryable: true });
    await expect(testAiAssistantConnection("deepseek", "test-key", request)).rejects.toMatchObject({
      retryable: false,
      message: expect.stringContaining("401"),
    });
  });
});

describe("版本静态分析", () => {
  it("记录翻页后才显示的原文变化，模型空报告也不会丢失两页的证据", async () => {
    const slide = (intro: string, title: string, example: string, cover: string) => `<title>产品介绍</title>
      <section class="slide"><h1>封面</h1><p>固定文案</p><p>${cover}</p></section>
      <section class="slide" hidden aria-labelledby="docs"><h2 id="docs">文档</h2><p>${intro}</p></section>
      <section class="slide" hidden aria-labelledby="mcp"><h2 id="mcp">${title}</h2><p>${example}</p>
        <div hidden>内部草稿 ${example}</div><input type="hidden" value="内部字段 ${example}"></section>
      <div hidden>内部文本 ${title}</div>
      <button id="next" aria-label="下一页">→</button>
      <script>const slides = [...document.querySelectorAll('.slide')];
        let page = 0;
        function showSlide(index) { page = index; slides.forEach((slide, position) => { slide.hidden = position !== page; }); }
        document.querySelector('#next').addEventListener('click', () => showSlide(page + 1));
      </script>`;
    const before = await writeSnapshotFiles({ "index.html": slide("网页上传", "发布原型", "返回预览链接", "封面旧说明") });
    const after = await writeSnapshotFiles({ "index.html": slide("网页上传与 MCP 更新", "原型与文档", "返回文档链接", "封面新说明") });
    const request = vi.fn<typeof fetch>(async () => providerResponse(JSON.stringify({ rows: [], needsVerification: false })));
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][1]?.body).not.toMatch(/网页上传|内部|返回文档链接/);
    expect(report.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ page: expect.stringContaining("第 2 页"), before: "网页上传", after: "网页上传与 MCP 更新", evidence: ["index.html"] }),
      expect.objectContaining({ page: expect.stringContaining("第 3 页"), before: "发布原型", after: "原型与文档" }),
      expect.objectContaining({ page: expect.stringContaining("第 3 页"), before: "返回预览链接", after: "返回文档链接" }),
    ]));
    expect(report.needsVerification).toBe(true);
    expect(JSON.stringify(report)).not.toMatch(/内部|固定文案/);
  });

  it("从标签页、折叠区和脚本显隐控件收集可见文案，排除固定隐藏块", async () => {
    const page = (text: string) => `<title>资料</title><button role="tab" aria-controls="help">帮助</button>
      <section id="help" role="tabpanel" hidden><p>${text}：帮助</p></section>
      <details id="faq"><summary>常见问题</summary><p>${text}：答复</p></details>
      <button aria-controls="extra" aria-expanded="false">补充说明</button><div id="extra" style="display:none"><p>${text}：补充</p></div>
      <style>.is-hidden { display: none }</style><section id="drawer" class="is-hidden"><h2>抽屉</h2><p>${text}：抽屉</p></section>
      <div id="removed" hidden><p>${text}：移除属性</p></div><div id="display" style="display:none"><p>${text}：显示样式</p></div>
      <div id="draft" hidden><p>${text}：草稿</p></div><div class="is-hidden"><p>${text}：内部 CSS 草稿</p></div>
      <script>document.querySelector('#drawer').classList.toggle('is-hidden');
        document.getElementById('removed').removeAttribute('hidden');
        document.querySelector('#display').style.display = 'block';</script>`;
    const before = await writeSnapshotFiles({ "index.html": page("之前") });
    const after = await writeSnapshotFiles({ "index.html": page("之后") });
    const request = vi.fn<typeof fetch>(async () => providerResponse(JSON.stringify({ rows: [], needsVerification: false })));
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(report.rows.map((row) => row.after)).toEqual(expect.arrayContaining([
      "之后：帮助", "之后：答复", "之后：补充", "之后：抽屉", "之后：移除属性", "之后：显示样式",
    ]));
    expect(JSON.stringify([report, request.mock.calls])).not.toMatch(/草稿/);
  });
  it("把普通表格中重复的新增行按钮合并，并定位到模块和列", async () => {
    const page = (extra: string) => `<title>价格管理</title><section><h2>地区价格配置</h2>
      <table><thead><tr><th>地区</th><th>操作</th></tr></thead><tbody>
      ${Array.from({ length: 55 }, (_, row) => `<tr><td>地区${row}</td><td><button>设置</button>${extra}</td></tr>`).join("")}
      </tbody></table></section>`;
    const before = await writeSnapshotFiles({ "index.html": page("") });
    const after = await writeSnapshotFiles({ "index.html": page("<button>复制</button>") });
    const request = vi.fn<typeof fetch>();
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).not.toHaveBeenCalled();
    expect(report.rows).toEqual([
      expect.objectContaining({ page: "地区价格配置 → 操作列", changeType: "新增按钮", before: "未显示「复制」按钮", after: "显示「复制」按钮", evidence: ["index.html"] }),
    ]);
  });

  it("识别脚本生成的跨模块操作列按钮并保留条件显示的证据", async () => {
    const page = (copy: string, remove: string) => `<title>施工任务测算价格管理</title><div id="root"></div>
      <script>
      const configSecret = "PRIVATE_SOURCE";
      function showRegion() {
        document.querySelector('#root').innerHTML = renderRegion();
        $('#region-results').innerHTML = '<table><thead><tr><th>地区</th><th>操作</th></tr></thead><tbody>' +
          regions.map(row => '<tr><td>' + row.name + '</td><td><button>设置</button>'${copy} + '</td></tr>').join('') + '</tbody></table>';
      }
      function showTasks() {
        document.querySelector('#root').innerHTML = renderTasks();
        $('#task-results').innerHTML = '<table><thead><tr><th>任务</th><th>操作</th></tr></thead><tbody>' +
          tasks.map(task => '<tr><td>' + task.name + '</td><td><button>设置</button>'${remove} + '</td></tr>').join('') + '</tbody></table>';
      }
      function renderRegion() {
        return '<section><div class="card-head"><span class="card-title">地区价格配置</span></div><div id="region-results"></div></section>';
      }
      function renderTasks() {
        return '<section><h2>施工任务信息</h2><div id="task-results"></div></section>';
      }
      </script>`;
    const before = await writeSnapshotFiles({ "index.html": page("", "") });
    const after = await writeSnapshotFiles({
      "index.html": page(` + '<button onclick="copyItem()">复制</button>'`,
        ` + (configured(task) ? '<button title="删除此任务" onclick="removeItem()">删除</button>' : '')`),
    });
    const request = vi.fn<typeof fetch>();
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).not.toHaveBeenCalled();
    expect(report.rows).toEqual([
      expect.objectContaining({ page: "地区价格配置 → 操作列", changeType: "新增按钮", after: expect.stringContaining("「复制」"), evidence: ["index.html"] }),
      expect.objectContaining({ page: "施工任务信息 → 操作列", changeType: "新增按钮", after: expect.stringContaining("「删除」"), verification: expect.stringContaining("显示条件"), evidence: ["index.html"] }),
    ]);
    expect(report.needsVerification).toBe(true);
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE_SOURCE|copyItem|removeItem|configured/);
  });

  it("使用 Codex 生成报告时保留版本证据校验", async () => {
    const [before, after] = await writeTitleVersions();
    const request = vi.fn<typeof fetch>(async (_url, options) => {
      const payload = JSON.parse(String(options?.body));
      const { changes } = JSON.parse(payload.input);
      expect(payload.text.format.schema.properties.rows.type).toBe("array");
      expect(changes[0].after).toContain("title 新标题");
      return Response.json({
        status: "completed",
        output: [
          { type: "reasoning", summary: [] },
          { type: "message", content: [{ type: "output_text", text: reportContent(changes[0].id) }] },
        ],
      });
    });
    const report = await generateVersionReport(before, after, "openai-test-key", request, "codex");
    expect(report.rows[0].evidence).toEqual(["index.html"]);
  });

  it("从打包的原型提取界面差异并将证据编号还原为相对文件名", async () => {
    const before = await writeSnapshotFiles({
      "index.html": `<title>旧标题</title><label for="phone">手机号</label><input id="phone">
        <button>旧文案</button><a href="another.html?token=BEFORE_QUERY">帮助</a>
        <script src="app.js?token=OLD_ASSET"></script>`,
      "another.html": "<title>另一个页面</title>",
      "app.js": `document.querySelector('#phone').addEventListener('blur', () => { document.querySelector('#phone').disabled = true });`,
    });
    const after = await writeSnapshotFiles({
      "index.html": `<title>新标题</title><label for="phone">手机号</label><input id="phone" required value="PRIVATE_FORM_VALUE">
        <button>新文案</button><a href="help.html?token=AFTER_QUERY#faq">帮助</a>
        <a href="https://external.example/path?secret=EXTERNAL_SECRET">外部链接</a>
        <img src="https://asset.example/IMAGE_SECRET"><!-- PRIVATE_COMMENT -->
        <script src="https://external.example/REMOTE_SCRIPT"></script>
        <script src="app.js?token=NEW_ASSET"></script>`,
      "help.html": "<title>常见问题</title>",
      "app.js": `document.querySelector('#phone').addEventListener('change', () => {
        document.querySelector('#phone').disabled = false;
        const secret = 'RAW_SCRIPT_SECRET';
        fetch('https://api.example/RAW_SCRIPT_ENDPOINT');
      });`,
    });

    const request = vi.fn<typeof fetch>(async (url, options) => {
      expect(url).toBe("https://api.deepseek.com/chat/completions");
      expect(options?.redirect).toBe("error");
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer PRIVATE_DEEPSEEK_KEY");
      const payload = JSON.parse(String(options?.body));
      expect(payload.model).toBe("deepseek-flash");
      expect(payload.response_format).toEqual({ type: "json_object" });
      const input = payload.messages.find((message: { role: string }) => message.role === "user").content;
      for (const secret of ["QUERY", "PRIVATE_FORM_VALUE", "PRIVATE_COMMENT", "PRIVATE_DEEPSEEK_KEY", "_ASSET", "RAW_SCRIPT_", "REMOTE_SCRIPT", "IMAGE_SECRET", "EXTERNAL_SECRET", "external.example", "asset.example", "analysis-test-", "app.js", "blur"]) {
        expect(input).not.toContain(secret);
      }
      for (const fact of ["旧标题", "新标题", "手机号", "required", "旧文案", "新文案", "another.html", "help.html#faq", "常见问题"]) {
        expect(input).toContain(fact);
      }
      const entry = JSON.parse(input).changes.find((change: { file: string }) => change.file === "index.html");
      return providerResponse(reportContent(entry.id));
    });

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "PRIVATE_DEEPSEEK_KEY", request)).resolves.toEqual({
      rows: [{ page: "欢迎页", changeType: "表单", before: "手机号可选", after: "手机号必填", verification: "留空并提交", evidence: ["index.html"] }],
      needsVerification: false,
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("比较界面区块、容器里的说明、表格和包内需求文档", async () => {
    const before = await writeSnapshotFiles({
      "index.html": '<h1>审批面板</h1><div><span>状态</span> 待审核</div><table><tr><th>客户</th></tr></table><aside>普通订单人工审核</aside><div hidden>内部草稿</div>',
      "docs/需求.md": '# 审核规则\n普通订单 24 小时内审核。\n\n```js\nconst privateSource = "PRIVATE";\n```',
    });
    const after = await writeSnapshotFiles({
      "index.html": '<h1>审批面板</h1><div><span>状态</span> 已审核</div><table><tr><th>客户</th><th>审核人</th></tr></table><aside>高风险订单双人审核</aside><div hidden>新版内部草稿</div>',
      "docs/需求.md": '# 审核规则\n普通订单 48 小时内审核。\n\n```js\nconst privateSource = "CHANGED";\n```',
      "说明.txt": "仅负责人可撤回订单。",
    });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const body = JSON.parse(String(options?.body));
      const { changes } = JSON.parse(body.messages[1].content);
      const page = changes.find((change: { file: string }) => change.file === "index.html");
      const doc = changes.find((change: { file: string }) => change.file === "docs/需求.md");
      expect(page.before.join(" ")).toContain("状态 待审核");
      expect(page.after.join(" ")).toContain("状态 已审核");
      expect(page.after.join(" ")).toContain("审核人");
      expect(page.after.join(" ")).toContain("高风险订单双人审核");
      expect(doc.before.join(" ")).toContain("24 小时");
      expect(doc.after.join(" ")).toContain("48 小时");
      expect(body.messages[1].content).toContain("仅负责人可撤回订单");
      expect(body.messages[1].content).not.toMatch(/内部草稿|privateSource/);
      return providerResponse(reportContent(doc.id));
    });
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(report.rows[0].evidence).toEqual(["docs/需求.md"]);
  });

  it("只改 JavaScript 事件且页面相同时不请求模型", async () => {
    const before = await writeSnapshotFiles({ "index.html": '<button onclick="oldHandler()">提交</button>', "app.js": "const oldHandler = () => 1;" });
    const after = await writeSnapshotFiles({ "index.html": '<button onclick="newHandler()">提交</button>', "app.js": "const newHandler = () => 2;" });
    const request = vi.fn<typeof fetch>();
    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request)).resolves.toEqual({ rows: [], needsVerification: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("提取默认隐藏的弹窗、入口改绑和文案，并保留布局来源", async () => {
    const page = (target: string, note: string, order: string) => `<title>订单管理</title>
      <link rel="stylesheet" href="assets/layout.css?token=PRIVATE_QUERY">
      <main><h1>订单管理</h1>${order}
      <section id="actions"><h2>操作区</h2><button aria-controls="${target}">订单工具</button></section>
      <dialog id="cancel" hidden aria-labelledby="cancel-title"><h2 id="cancel-title">取消订单</h2>
        <p>${note}</p><label>补充原因<textarea>PRIVATE_FORM_VALUE</textarea></label>
        <button>确认取消</button><div hidden>PRIVATE_HIDDEN_CHILD</div>
      </dialog>
      <aside id="archive" popover aria-label="归档订单"><p>归档后可在历史中搜索。</p></aside>
      </main>`;
    const search = "<section><h2>搜索订单</h2></section>";
    const results = "<section><h2>订单列表</h2></section>";
    const before = await writeSnapshotFiles({
      "index.html": page("cancel", "取消后可重新提交。", search + results),
      "assets/layout.css": "main > #actions { display: grid; grid-template-columns: repeat(3, 1fr); }",
    });
    const after = await writeSnapshotFiles({
      "index.html": page("archive", "取消后需重新创建订单。", results + search),
      "assets/layout.css": "main > #actions { display: grid; grid-template-columns: repeat(2, 1fr); }\n@media (max-width: 640px) { main #actions { grid-template-columns: 1fr; } }",
    });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const { changes } = JSON.parse(JSON.parse(String(options?.body)).messages[1].content);
      const html = changes.find((change: { file: string }) => change.file === "index.html");
      const css = changes.find((change: { file: string }) => change.file === "assets/layout.css");
      expect(html.before.join(" ")).toMatch(/订单工具.*取消订单/);
      expect(html.after.join(" ")).toMatch(/订单工具.*归档订单/);
      expect(html.before.join(" ")).toMatch(/取消订单.*取消后可重新提交/);
      expect(html.after.join(" ")).toMatch(/取消订单.*取消后需重新创建订单/);
      expect(html.after.join(" ")).toMatch(/区块顺序.*订单列表.*搜索订单/);
      expect(css.before.join(" ")).toMatch(/操作区.*repeat\(3, 1fr\)/);
      expect(css.after.join(" ")).toMatch(/操作区.*repeat\(2, 1fr\)/);
      expect(css.after.join(" ")).toContain("max-width: 640px");
      expect(JSON.stringify(changes)).not.toContain("PRIVATE_");
      return providerResponse(reportContent(css.id));
    });
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).toHaveBeenCalledOnce();
    expect(report.rows[0].evidence).toEqual(["assets/layout.css"]);
  });

  it("从打包的脚本提取弹窗文案与有明确目标的点击绑定", async () => {
    const page = '<title>订单管理</title><button id="entry">处理订单</button><dialog id="restore" aria-label="恢复订单"></dialog><script src="./scripts/ui.js"></script>';
    const script = (note: string, target: string) => `
      function openCopy() { modal('复制订单', '<p>${note}</p><label>目标部门<input placeholder="选择部门" value="PRIVATE_VALUE"></label><button>确认复制</button>'); }
      document.getElementById('entry').addEventListener('click', () => ${target});
      const secret = 'PRIVATE_SCRIPT';
    `;
    const before = await writeSnapshotFiles({ "index.html": page, "scripts/ui.js": script("请选择部门。", "openCopy()") });
    const after = await writeSnapshotFiles({ "index.html": page, "scripts/ui.js": script("请选择有权限的部门。", "document.getElementById('restore').showModal()") });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const { changes } = JSON.parse(JSON.parse(String(options?.body)).messages[1].content);
      const js = changes.find((change: { file: string }) => change.file === "scripts/ui.js");
      expect(js.before.join(" ")).toMatch(/处理订单.*复制订单/);
      expect(js.after.join(" ")).toMatch(/处理订单.*恢复订单/);
      expect(js.before.join(" ")).toMatch(/复制订单.*请选择部门/);
      expect(js.after.join(" ")).toMatch(/复制订单.*请选择有权限的部门/);
      expect(JSON.stringify(changes)).not.toMatch(/PRIVATE_|openCopy|showModal/);
      return providerResponse(reportContent(js.id));
    });
    const report = await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).toHaveBeenCalledOnce();
    expect(report.rows[0].evidence).toEqual(["scripts/ui.js"]);
  });

  it("长说明末尾的改动和新增的多行文本框都有证据", async () => {
    const introduction = "这段公开说明补充了适用范围和审核要求。".repeat(8);
    const before = await writeSnapshotFiles({
      "index.html": `<section aria-label="审核规则"><p>${introduction}截止时间为一天。</p></section>`,
    });
    const after = await writeSnapshotFiles({
      "index.html": `<section aria-label="审核规则"><p>${introduction}截止时间为两天。</p><textarea aria-label="补充说明">PRIVATE_DEFAULT_TEXT</textarea></section>`,
    });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const [change] = JSON.parse(JSON.parse(String(options?.body)).messages[1].content).changes;
      expect(change.before.join(" ")).toContain("截止时间为一天");
      expect(change.after.join(" ")).toContain("截止时间为两天");
      expect(change.after.join(" ")).toContain("[审核规则] textarea 补充说明");
      expect(change.after.join(" ")).not.toContain("PRIVATE_DEFAULT_TEXT");
      return providerResponse(reportContent(change.id));
    });
    await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).toHaveBeenCalledOnce();
  });

  it("把同一区域里顺序或数量发生变化的元素交给模型", async () => {
    const before = await writeSnapshotFiles({ "index.html": "<nav><button>首页</button><button>订单</button></nav>" });
    const after = await writeSnapshotFiles({ "index.html": "<nav><button>订单</button><button>首页</button><button>订单</button></nav>" });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const { changes } = JSON.parse(JSON.parse(String(options?.body)).messages[1].content);
      expect(changes[0].before.join(" ")).toMatch(/顺序.*首页.*订单/);
      expect(changes[0].after.join(" ")).toMatch(/顺序.*订单.*首页.*订单/);
      return providerResponse(reportContent(changes[0].id));
    });
    await generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request);
    expect(request).toHaveBeenCalledOnce();
  });

  it("旧版单页和打包入口的内容相同时不读取同目录其他项目", async () => {
    const legacy = await writeSnapshotFiles({ "old-random.html": "<title>相同页面</title>", "unrelated.html": "<title>其他项目</title>" });
    const current = await writeSnapshotFiles({ "index.html": "<title>相同页面</title>" });
    const request = vi.fn<typeof fetch>();

    await expect(generateVersionReport(`${legacy}/old-random.html`, `${current}/index.html`, "key", request)).resolves.toEqual({ rows: [], needsVerification: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("某一份版本快照不存在时不提交请求", async () => {
    const [, after] = await writeTitleVersions();
    const request = vi.fn<typeof fetch>();

    await expect(generateVersionReport("missing-snapshot/index.html", after, "key", request)).rejects.toMatchObject({ name: "VersionAnalysisError", retryable: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("跳过超出单文件限制的内容并保留需要人工验证的状态", async () => {
    const before = await writeSnapshotFiles({ "index.html": `<title>${"深".repeat(180_000)}</title>` });
    const after = await writeSnapshotFiles({ "index.html": "<title>新标题</title>" });
    const request = vi.fn<typeof fetch>();

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request)).resolves.toEqual({ rows: [], needsVerification: true });
    expect(request).not.toHaveBeenCalled();
  });

  it("只发送有界证据并保留截断状态", async () => {
    const beforeFiles: Record<string, string> = {};
    const afterFiles: Record<string, string> = {};
    for (let index = 0; index < 30; index += 1) {
      const file = index === 0 ? "index.html" : `page-${index}.html`;
      beforeFiles[file] = `<title>旧标题-${index}</title>`;
      afterFiles[file] = beforeFiles[file] + Array.from({ length: 100 }, (_, control) => `<button>${`${index}-${control}-${"中".repeat(100)}`}</button>`).join("");
    }
    const before = await writeSnapshotFiles(beforeFiles);
    const after = await writeSnapshotFiles(afterFiles);
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const body = JSON.parse(String(options?.body));
      const content = body.messages.find((message: { role: string }) => message.role === "user").content;
      expect(Buffer.byteLength(content)).toBeLessThan(50_000);
      expect(JSON.parse(content).incomplete).toBe(true);
      return providerResponse(reportContent("E1"));
    });

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request)).resolves.toMatchObject({ needsVerification: true });
  });

  it("提取按钮类型和选项变化", async () => {
    const before = await writeSnapshotFiles({
      "index.html": '<button type="button">提交</button><select><option>北京</option></select><form></form>',
    });
    const after = await writeSnapshotFiles({
      "index.html": `<button type="submit">提交</button><select><option selected>上海</option></select>
        <form onsubmit="event.preventDefault()"></form>`,
    });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const body = JSON.parse(String(options?.body));
      const content = JSON.parse(body.messages[1].content).changes[0];
      expect(content.before.join(" ")).toContain("button/button 提交");
      expect(content.before.join(" ")).toContain("北京");
      expect(content.after.join(" ")).toContain("button/submit 提交");
      expect(content.after.join(" ")).toContain("上海");
      expect(content.after.join(" ")).not.toContain("preventDefault");
      return providerResponse(reportContent(content.id));
    });

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request)).resolves.toMatchObject({ needsVerification: false });
  });

  it("删除提取文本中的凭据模式和配置的 API Key", async () => {
    const before = await writeSnapshotFiles({ "index.html": "<title>旧标题</title>" });
    const after = await writeSnapshotFiles({
      "index.html": `<title>欢迎 PROTOTYPE_SECRET_KEY</title><button>API_KEY=hidden-credential</button>
        <h1>https://example.com/path?access_token=external-token</h1><input id="password" placeholder="token=placeholder-token">`,
    });
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const payload = String(options?.body);
      for (const sensitive of ["PROTOTYPE_SECRET_KEY", "hidden-credential", "external-token", "placeholder-token", "example.com"]) {
        expect(payload).not.toContain(sensitive);
      }
      return providerResponse(reportContent("E1"));
    });

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "PROTOTYPE_SECRET_KEY", request)).resolves.toMatchObject({ rows: expect.any(Array) });
  });

  it.each(["not-json", JSON.stringify({ rows: "bad", needsVerification: false }), reportContent("E999")])("拒绝格式或证据无效的模型报告 %s", async (content) => {
    const [before, after] = await writeTitleVersions();
    const request = vi.fn<typeof fetch>(async () => providerResponse(content));

    await expect(generateVersionReport(before, after, "key", request)).rejects.toBeInstanceOf(VersionAnalysisError);
  });

  it.each([[408, true], [429, true], [503, true], [401, false], [402, false], [403, false]] as const)("将 DeepSeek %s 的可重试状态标记为 %s", async (status, retryable) => {
    const [before, after] = await writeTitleVersions();
    const request = vi.fn<typeof fetch>(async () => new Response("PRIVATE_UPSTREAM_BODY", { status }));

    const error = await generateVersionReport(before, after, "PRIVATE_DEEPSEEK_KEY", request).catch((result: unknown) => result);
    expect(error).toBeInstanceOf(VersionAnalysisError);
    expect(error).toMatchObject({ retryable, message: expect.stringMatching(/[\u4e00-\u9fff]/) });
    expect(String(error)).not.toMatch(/PRIVATE_/);
  });

  it("截断无法完成的模型响应可重试", async () => {
    const [before, after] = await writeTitleVersions();
    const request = vi.fn<typeof fetch>(async () => providerResponse("{", "length"));

    await expect(generateVersionReport(before, after, "key", request)).rejects.toMatchObject({ retryable: true });
  });

  it("忽略重复控件中未知变化的结果时标记证据不完整", async () => {
    const controls = Array.from({ length: 150 }, (_, index) => `<button>控件${index}</button>`).join("");
    const before = await writeSnapshotFiles({ "index.html": `<title>首页</title>${controls}` });
    const after = await writeSnapshotFiles({ "index.html": `<title>首页</title>${controls}<input required>` });
    const request = vi.fn<typeof fetch>();

    await expect(generateVersionReport(`${before}/index.html`, `${after}/index.html`, "key", request)).resolves.toEqual({ rows: [], needsVerification: true });
    expect(request).not.toHaveBeenCalled();
  });
});
