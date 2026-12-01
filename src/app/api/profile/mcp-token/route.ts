import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { decryptMcpToken, issueMcpToken, loadMcpToken, mcpJson, revokeMcpToken } from "@/lib/mcp-access-token";
import { isMcpHttpsRequest, mcpAvailable } from "@/lib/mcp-availability";
import { readRequestJson } from "@/lib/request-json";

const schema = z.object({ action: z.enum(["generate", "reveal", "rotate", "revoke"]) });

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mcpJson({ message: "请先登录" }, 401);
  const enabled = mcpAvailable && isMcpHttpsRequest(request);
  return mcpJson({ enabled, configured: enabled && Boolean(await loadMcpToken(user.id)) });
}

export async function POST(request: Request) {
  if (!mcpAvailable || !isMcpHttpsRequest(request)) return mcpJson({ message: "当前部署未启用 MCP" }, 503);
  if (request.headers.get("origin") !== new URL(env.manageUrl).origin) {
    return mcpJson({ message: "请求来源校验失败" }, 403);
  }
  const user = await getCurrentUser();
  if (!user) return mcpJson({ message: "请先登录" }, 401);
  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) return mcpJson({ message: "Token 操作无效" }, 400);
  const { action } = parsed.data;
  if (action === "revoke") {
    await revokeMcpToken(user.id);
    return mcpJson({ configured: false });
  }
  if (action === "reveal") {
    const token = decryptMcpToken(await loadMcpToken(user.id));
    return token ? mcpJson({ configured: true, token }) : mcpJson({ message: "请生成或刷新 MCP Token" }, 404);
  }
  const token = await issueMcpToken(user.id, action === "rotate");
  return token ? mcpJson({ configured: true, token }) : mcpJson({ message: "无法读取当前 Token，请刷新后重试" }, 409);
}
