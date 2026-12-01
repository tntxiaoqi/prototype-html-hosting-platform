import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";

export async function GET(request: Request) {
  const auth = await authenticateMcp(request);
  return auth.response ?? mcpJson({ connected: true });
}
