"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/client-clipboard";
import styles from "./mcp-settings.module.css";

const examples = [
  {
    title: "查找原型和文档",
    prompt: "用氧屋原型 MCP 查找「报销审批」原型，列出我能查看的项目和各自所属部门。找到财务部的项目后，列出它的测试文档。",
  },
  {
    title: "查看历史版本",
    prompt: "查看财务部「报销审批」原型的最近三个版本，给我 V2 的预览链接和已有的变更报告。再读取「测试说明.md」的上一版。",
  },
  {
    title: "发布原型",
    prompt: "把当前工作区的 dist 文件夹发布到财务部的「报销审批」原型。先核对项目和当前版本，发布后告诉我新版本号和预览链接。",
  },
  {
    title: "上传 Markdown 或 HTML 文档",
    prompt: "把工作区里的「测试说明.md」上传到财务部「报销审批」原型，类型选「测试文档」。如果已有同名文档，先告诉我当前版本，等我确认再更新。",
  },
  {
    title: "把多张图片存为一份文档",
    prompt: "把工作区里的「01-填写.png」「02-提交.png」「03-结果.png」按这个顺序上传到「报销审批」原型，合成一份名为「验收截图」的测试文档，描述写「从填单到完成的三个步骤」。",
  },
  {
    title: "保存链接文档",
    prompt: "给财务部「报销审批」原型新增一份链接文档，标题是「回归用例表」，地址是 https://example.com/cases，描述是「每周更新的回归测试清单」。",
  },
];

export function McpUsageGuide() {
  const [copied, setCopied] = useState<string>();
  const [copyError, setCopyError] = useState<string>();

  async function copyExample(title: string, prompt: string) {
    setCopied(undefined);
    setCopyError(undefined);
    if (await copyText(prompt).catch(() => false)) setCopied(title);
    else setCopyError(title);
  }

  return (
    <>
      <section id="mcp-guide" className={styles.guide} aria-labelledby="mcp-guide-heading">
        <header className={styles.guideHeader}>
          <h2 id="mcp-guide-heading">使用说明</h2>
          <p>把示例复制到 Codex 或 Cursor 的聊天框，换成你的项目名和文件名。</p>
        </header>
        <div className={styles.examples}>
          {examples.map(({ title, prompt }) => (
            <article key={title} className={styles.example}>
              <h3>{title}</h3>
              <p>{prompt}</p>
              <button type="button" className="ui-button" onClick={() => void copyExample(title, prompt)}
                aria-label={copied === title ? "已复制" : "复制示例 · " + title}>
                {copied === title ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copied === title ? "已复制" : "复制示例"}
              </button>
              {copyError === title ? <p className="field-error" role="status">浏览器未允许复制。请选中上面的文字手动复制。</p> : null}
            </article>
          ))}
        </div>
      </section>
      <section id="mcp-faq" className={styles.guide} aria-labelledby="mcp-faq-heading">
        <header className={styles.guideHeader}><h2 id="mcp-faq-heading">常见问题</h2></header>
        <div className={styles.faq}>
          <details><summary>AI 提示没有连接到平台</summary><p>确认电脑上已装 Node.js 22 或更新版本。回到本页重新复制配置，替换客户端里的氧屋配置后重开客户端，再让 AI 检查连接。仍然失败时，把错误提示发给同事协助，配置全文里包含你的个人凭证。</p></details>
          <details><summary>已经用过 MCP，怎么获取新功能</summary><p>沿用现有 Token，重新复制本页生成的配置，替换客户端里原有的氧屋配置，然后重开客户端。</p></details>
          <details><summary>AI 找不到我的文件</summary><p>先把文件移到配置时选的工作区目录或它的子目录，再把确切文件名告诉 AI。Codex 需要填写本机目录的完整路径。Cursor 留空时使用当前打开的工作区。</p></details>
          <details><summary>查不到项目，或查到了却不能更新</summary><p>先确认网页上能打开项目。查询和更新分别沿用网页上的权限。同名项目可以加上所属部门和负责人，让 AI 先列出候选。</p></details>
          <details><summary>上传支持哪些文件</summary><p>原型支持 HTML、ZIP、RAR 或带首页的静态文件夹，文件或解压后内容最多 50 MiB。文档支持 Markdown、HTML、链接和 PNG、JPG、WebP、GIF 图片。文本文档最多 1 MiB，图片每份最多 20 张、单张最多 5 MiB、合计最多 50 MiB。</p></details>
          <details><summary>AI 提示版本已变更或文档已存在</summary><p>请 AI 重新读取当前版本，先确认目标和现有内容，再发布下一版。同名文件文档创建时会提示已有版本。</p></details>
        </div>
      </section>
    </>
  );
}
