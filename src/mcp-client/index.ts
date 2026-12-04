import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";
import { documentFormats, documentKindLabels, documentKinds, maxDocumentDescriptionLength, maxMcpDocumentImages } from "../lib/project-document-types";
import { mcpDocumentFilters, mcpPageFields, mcpPrototypeFilters } from "../lib/mcp-query";
import { createPlatformClient, PlatformError } from "./platform";
import connector from "./version.json";
import { localRootPaths, readDocumentImageSources, readDocumentSource, readPrototypeSource } from "./workspace";

const projectIdSchema = z.uuid().describe("在平台原型操作菜单中复制的原型 ID");
const documentIdSchema = z.uuid().describe("在平台文档页复制的文档 ID");
const sourcePathSchema = z.string().min(1).describe("工作区中的 HTML、ZIP、RAR 文件或静态产物目录路径");
const documentSourceFields = {
  format: z.enum(documentFormats).optional().describe("省略时按 sourcePath 或 imagePaths 判断格式，链接需提供 link"),
  sourcePath: z.string().min(1).optional().describe("已授权工作区中的 UTF-8 Markdown 或 HTML 文件路径，也可指定一张图片"),
  imagePaths: z.array(z.string().min(1)).min(1).max(maxMcpDocumentImages).optional().describe("图片路径，按文档显示顺序排列"),
  name: z.string().trim().min(1).max(160).optional().describe("链接标题，或新建图片文档的名称"),
  externalUrl: z.string().trim().max(2048).optional().describe("链接文档的 HTTP 或 HTTPS 地址"),
  description: z.string().max(maxDocumentDescriptionLength).optional().describe("链接或图片文档的描述，更新时省略则保留"),
};
const kindSchema = z.enum(documentKinds).optional().describe(
  `文档类型。${documentKinds.map((kind) => `${kind}（${documentKindLabels[kind]}）`).join("、")}。省略时归入其他。`,
);
const operationIdSchema = z.uuid().optional().describe("可选的发布请求 ID。重试同一次发布时复用这个 ID");
const maxVersion = 2_147_483_647;
const versionSchema = z.number().int().positive().max(maxVersion);

function queryEndpoint(path: string, fields: Record<string, string | number | boolean | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) query.set(key, String(value));
  }
  return query.size ? path + "?" + query.toString() : path;
}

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
    { instructions: "用 prototype_get 校验连接。先用 prototype_list 和 document_list 查找资源。更新前查询当前版本，使用当前版本号作为 expectedVersion，并使用用户指定的工作区文件。" },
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
  ) {
    try {
      const file = await readPrototypeSource(sourcePath, await workspaceRoots(signal));
      const form = new FormData();
      form.set("file", file);
      form.set("operationId", operationId);
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      const result = await platform.request<Record<string, unknown>>(endpoint, form, signal);
      return toolResult({ ...result, operationId });
    } catch (error) {
      return toolError(error, operationId);
    }
  }

  async function read(endpoint: string, signal: AbortSignal) {
    try {
      return toolResult(await platform.request<Record<string, unknown>>(endpoint, undefined, signal));
    } catch (error) {
      return toolError(error);
    }
  }

  async function publishDocument(
    endpoint: string,
    { format, sourcePath, imagePaths, name, externalUrl, description }: z.infer<z.ZodObject<typeof documentSourceFields>>,
    operationId: string,
    fields: Record<string, string>,
    signal: AbortSignal,
  ) {
    try {
      const form = new FormData();
      form.set("operationId", operationId);
      for (const [key, value] of Object.entries({ ...fields, format, name, externalUrl, description })) {
        if (value !== undefined) form.set(key, value);
      }
      if (format === "link") {
        if (!name || !externalUrl || sourcePath || imagePaths) throw new Error("链接文档需要标题和链接，不支持同时上传文件。");
      } else if (format === "image" || imagePaths || (sourcePath && /\.(?:png|jpe?g|webp|gif)$/i.test(sourcePath))) {
        if ((format && format !== "image") || (sourcePath && imagePaths) || (!sourcePath && !imagePaths)) {
          throw new Error("请提供一个图片路径，或按顺序提供一组图片路径。");
        }
        const images = await readDocumentImageSources(imagePaths ?? [sourcePath!], await workspaceRoots(signal));
        for (const image of images) form.append("images", image);
      } else {
        if (!sourcePath) throw new Error("请指定工作区中的 Markdown 或 HTML 文件路径。");
        form.set("file", await readDocumentSource(sourcePath, await workspaceRoots(signal), format));
      }
      const result = await platform.request<Record<string, unknown>>(endpoint, form, signal);
      return toolResult({ ...result, operationId });
    } catch (error) {
      return toolError(error, operationId);
    }
  }

  const readOnly = { readOnlyHint: true, openWorldHint: true };
  server.registerTool("prototype_list", {
    title: "查找原型",
    description: "按名称、归属部门（名称或 ID）和标签筛选可见原型，返回项目 ID、部门、负责人和当前版本。通过 nextOffset 继续分页。",
    inputSchema: mcpPrototypeFilters,
    annotations: readOnly,
  }, async (filters, { signal }) => read(queryEndpoint("/projects", filters), signal));

  server.registerTool("prototype_versions", {
    title: "查看原型版本列表",
    description: "列出原型版本、上传信息、历史预览链接和 AI 分析状态，通过 nextOffset 继续分页。",
    inputSchema: { projectId: projectIdSchema, ...mcpPageFields },
    annotations: readOnly,
  }, async ({ projectId, ...page }, { signal }) =>
    read(queryEndpoint("/projects/" + projectId, { ...page, history: true }), signal));

  server.registerTool("prototype_get", {
    title: "查看原型",
    description: "查看原型当前版本和预览链接，指定 version 时读取该版本及 AI 变更报告。省略参数时测试连接。",
    inputSchema: { projectId: projectIdSchema.optional(), version: versionSchema.optional() },
    annotations: readOnly,
  }, async ({ projectId, version }, { signal }) => {
    if (!projectId && version !== undefined) return toolError(new Error("查看历史版本时请提供原型 ID。"));
    return read(projectId ? queryEndpoint("/projects/" + projectId, { version }) : "/session", signal);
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

  server.registerTool("document_list", {
    title: "查找项目文档",
    description: "列出可见项目的文档，可按名称、类型、格式筛选，通过 nextOffset 继续分页。",
    inputSchema: { projectId: projectIdSchema, ...mcpDocumentFilters },
    annotations: readOnly,
  }, async (filters, { signal }) => read(queryEndpoint("/documents", filters), signal));

  server.registerTool("document_get", {
    title: "查看文档",
    description: "读取指定文档的 Markdown、HTML、链接或图片附件清单，附版本列表。省略 version 时读取当前版，更新请使用 currentVersion。",
    inputSchema: { documentId: documentIdSchema, version: versionSchema.optional() },
    annotations: readOnly,
  }, async ({ documentId, version }, { signal }) =>
    read(queryEndpoint("/documents/" + documentId, { version }), signal));

  server.registerTool("document_image_get", {
    title: "读取文档图片",
    description: "用 document_get 返回的文档 ID、版本号和图片 ID 读取该版本的图片附件。",
    inputSchema: { documentId: documentIdSchema, version: versionSchema, imageId: z.uuid() },
    annotations: readOnly,
  }, async ({ documentId, version, imageId }, { signal }) => {
    try {
      const result = await platform.request<{ data: string; mimeType: string }>(
        queryEndpoint("/documents/" + documentId + "/images/" + imageId, { version }), undefined, signal,
      );
      const response = toolResult({ documentId, version, imageId, mimeType: result.mimeType });
      return { ...response, content: [...response.content, { type: "image" as const, data: result.data, mimeType: result.mimeType }] };
    } catch (error) {
      return toolError(error);
    }
  });

  server.registerTool("document_create", {
    title: "上传新文档",
    description: "为指定原型创建 Markdown、HTML、链接或有序图片文档。遇到同名文件文档时返回已有文档 ID 和版本。",
    inputSchema: { projectId: projectIdSchema, ...documentSourceFields, kind: kindSchema, operationId: operationIdSchema },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ projectId, kind, operationId, ...source }, { signal }) =>
    publishDocument("/documents", source, operationId ?? randomUUID(), { projectId, ...(kind ? { kind } : {}) }, signal));

  server.registerTool("document_update", {
    title: "保存文档新版本",
    description: "以原有格式保存文档下一版。多图更新按传入顺序替换图片，链接更新需提供标题和链接。",
    inputSchema: {
      documentId: documentIdSchema,
      ...documentSourceFields,
      expectedVersion: versionSchema.describe("document_get 返回的 currentVersion"),
      operationId: operationIdSchema,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ documentId, expectedVersion, operationId, ...source }, { signal }) =>
    publishDocument("/documents/" + documentId, source, operationId ?? randomUUID(), { expectedVersion: String(expectedVersion) }, signal));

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
