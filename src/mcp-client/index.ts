import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";
import { documentKindLabels, documentKinds, type DocumentKind } from "../lib/project-document-types";
import { createPlatformClient, PlatformError } from "./platform";
import connector from "./version.json";
import { localRootPaths, readMarkdownSource, readPrototypeSource } from "./workspace";

type PrototypeResult = {
  projectId: string;
  name: string;
  version: number;
  previewUrl: string;
  analysisStatus: string;
};

type DocumentResult = {
  documentId: string;
  projectId: string;
  name: string;
  kind: DocumentKind;
  tags: string[];
  version: number;
  documentUrl: string;
};

const projectIdSchema = z.uuid().describe("在平台原型操作菜单中复制的原型 ID");
const documentIdSchema = z.uuid().describe("在平台文档页复制的文档 ID");
const sourcePathSchema = z.string().min(1).describe("工作区中的 HTML、ZIP、RAR 文件或静态产物目录路径");
const markdownPathSchema = z.string().min(1).describe("已授权工作区中的 UTF-8 .md 文件路径");
const kindSchema = z.enum(documentKinds).optional().describe(
  `文档类型。${documentKinds.map((kind) => `${kind}（${documentKindLabels[kind]}）`).join("、")}。省略时归入其他。`,
);
const operationIdSchema = z.uuid().optional().describe("可选的发布请求 ID。重试同一次发布时复用这个 ID");
const maxVersion = 2_147_483_647;

function toolResult(data: Record<string, unknown>, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
    isError,
  };
}

function toolError(error: unknown, operationId?: string) {
  const message = error instanceof Error ? error.message : "操作失败。";
  if (error instanceof PlatformError) {
    return toolResult({ message, code: error.code, currentVersion: error.currentVersion, documentId: error.documentId, operationId }, true);
  }
  return toolResult({ message, operationId }, true);
}

function createConnector() {
  const platform = createPlatformClient(process.env.OXYGEN_MCP_URL ?? "", process.env.OXYGEN_MCP_TOKEN ?? "");
  const server = new McpServer(
    connector,
    { instructions: "用 prototype_get 校验连接。更新前先用 prototype_get 或 document_get 查询当前版本，将其作为 expectedVersion，并使用用户指定的工作区文件。" },
  );

  async function workspaceRoots(signal: AbortSignal) {
    if (server.server.getClientCapabilities()?.roots) {
      try {
        const supplied = await server.server.listRoots(undefined, { signal, timeout: 5_000 });
        const roots = localRootPaths(supplied.roots);
        if (roots.length) return roots;
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    const fallback = process.env.OXYGEN_MCP_WORKSPACE?.trim();
    return fallback ? [fallback] : [];
  }

  async function publish(
    endpoint: string,
    sourcePath: string,
    operationId: string,
    fields: Record<string, string>,
    signal: AbortSignal,
    readSource = readPrototypeSource,
  ) {
    try {
      const file = await readSource(sourcePath, await workspaceRoots(signal));
      const form = new FormData();
      form.set("file", file);
      form.set("operationId", operationId);
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      const result = await platform.request<PrototypeResult | DocumentResult>(endpoint, form, signal);
      return toolResult({ ...result, operationId });
    } catch (error) {
      return toolError(error, operationId);
    }
  }

  server.registerTool("prototype_get", {
    title: "查看原型",
    description: "查看指定原型的名称、当前版本、预览链接和 AI 分析状态。省略原型 ID 时测试连接。",
    inputSchema: { projectId: projectIdSchema.optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ projectId }, { signal }) => {
    try {
      if (!projectId) return toolResult(await platform.request<{ connected: true }>("/session", undefined, signal));
      return toolResult(await platform.request<PrototypeResult>(`/projects/${projectId}`, undefined, signal));
    } catch (error) {
      return toolError(error);
    }
  });

  server.registerTool("prototype_create", {
    title: "发布新原型",
    description: "上传指定的本地原型文件或静态产物目录，发布为新原型的 v1。",
    inputSchema: {
      sourcePath: sourcePathSchema,
      name: z.string().trim().min(1).max(80).optional().describe("原型名称，默认使用文件或目录名"),
      operationId: operationIdSchema,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ sourcePath, name, operationId }, { signal }) =>
    publish("/projects", sourcePath, operationId ?? randomUUID(), name ? { name } : {}, signal));

  server.registerTool("prototype_update", {
    title: "发布原型新版本",
    description: "上传指定的本地原型文件或静态产物目录，为目标原型发布下一版并保留历史版本。",
    inputSchema: {
      projectId: projectIdSchema,
      sourcePath: sourcePathSchema,
      expectedVersion: z.number().int().positive().max(maxVersion).describe("prototype_get 返回的当前版本号"),
      operationId: operationIdSchema,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ projectId, sourcePath, expectedVersion, operationId }, { signal }) =>
    publish(`/projects/${projectId}`, sourcePath, operationId ?? randomUUID(), { expectedVersion: String(expectedVersion) }, signal));

  server.registerTool("document_get", {
    title: "查看文档",
    description: "按文档 ID 查询当前 Markdown、版本、类型、标签和文档链接。",
    inputSchema: { documentId: documentIdSchema },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ documentId }, { signal }) => {
    try {
      return toolResult(await platform.request<DocumentResult & { markdown: string }>(`/documents/${documentId}`, undefined, signal));
    } catch (error) {
      return toolError(error);
    }
  });

  server.registerTool("document_create", {
    title: "上传新文档",
    description: "将工作区中的 UTF-8 .md 文件按文件名上传到指定原型，创建文档 v1。省略类型时归入其他。遇到同名文档时返回已有文档 ID 和版本。用户确认更新后使用 document_update。",
    inputSchema: { projectId: projectIdSchema, sourcePath: markdownPathSchema, kind: kindSchema, operationId: operationIdSchema },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ projectId, sourcePath, kind, operationId }, { signal }) =>
    publish("/documents", sourcePath, operationId ?? randomUUID(), { projectId, ...(kind ? { kind } : {}) }, signal, readMarkdownSource));

  server.registerTool("document_update", {
    title: "保存文档新版本",
    description: "将工作区中的 UTF-8 .md 文件保存为目标文档的下一版，保留文件名、类型、标签和历史版本。",
    inputSchema: {
      documentId: documentIdSchema,
      sourcePath: markdownPathSchema,
      expectedVersion: z.number().int().positive().max(maxVersion).describe("document_get 返回的当前版本号"),
      operationId: operationIdSchema,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ documentId, sourcePath, expectedVersion, operationId }, { signal }) =>
    publish(`/documents/${documentId}`, sourcePath, operationId ?? randomUUID(), { expectedVersion: String(expectedVersion) }, signal, readMarkdownSource));

  return server;
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) < 22) {
    throw new Error("氧屋原型 MCP 连接器需要 Node.js 22 或更新版本。");
  }
  await createConnector().connect(new StdioServerTransport());
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "无法启动氧屋原型 MCP 连接器。");
  process.exitCode = 1;
});
