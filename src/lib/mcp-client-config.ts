import { urlUnderBase } from "@/lib/app-path";
import connector from "@/mcp-client/version.json";

export type McpClient = "codex" | "cursor";
export type McpClientSystem = "windows" | "unix";

export function formatMcpClientConfig({
  client, system, manageUrl, token, workspace,
}: {
  client: McpClient;
  system: McpClientSystem;
  manageUrl: string;
  token: string;
  workspace?: string;
}) {
  const serverUrl = manageUrl.replace(/\/+$/, "");
  const packageUrl = urlUnderBase(serverUrl, `/mcp-client/${connector.name}-${connector.version}.tgz`);
  const npmArgs = ["--yes", `--package=${packageUrl}`, "--", connector.name];
  const command = system === "windows" ? "cmd.exe" : "npx";
  const args = system === "windows" ? ["/d", "/c", "npx", ...npmArgs] : npmArgs;
  const directory = workspace?.trim();
  const env = {
    OXYGEN_MCP_URL: serverUrl,
    OXYGEN_MCP_TOKEN: token,
    ...(directory ? { OXYGEN_MCP_WORKSPACE: directory } : {}),
  };
  if (client === "cursor") {
    return JSON.stringify({ mcpServers: { "oxygen-prototype": { command, args, env } } }, null, 2);
  }
  return [
    "[mcp_servers.oxygen-prototype]",
    `command = ${JSON.stringify(command)}`,
    `args = [${args.map((arg) => JSON.stringify(arg)).join(", ")}]`,
    "",
    "[mcp_servers.oxygen-prototype.env]",
    ...Object.entries(env).map(([name, value]) => `${name} = ${JSON.stringify(value)}`),
  ].join("\n");
}
