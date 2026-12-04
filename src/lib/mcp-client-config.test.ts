import { describe, expect, it } from "vitest";
import { formatMcpClientConfig } from "./mcp-client-config";
import connector from "../mcp-client/version.json";

const manageUrl = "https://192.0.2.10:8082/manage/";
const token = "test-token";

describe("MCP 客户端配置", () => {
  it("生成 Windows Cursor JSON，将凭据放进环境变量", () => {
    const config = JSON.parse(formatMcpClientConfig({
      client: "cursor", system: "windows", manageUrl, token, workspace: " C:\\work\\静态 原型 ",
    }));
    expect(config).toEqual({
      mcpServers: {
        "oxygen-prototype": {
          command: "cmd.exe",
          args: ["/d", "/c", "npx", "--yes", "--package=https://192.0.2.10:8082/manage/mcp-client/oxygen-prototype-mcp-" + connector.version + ".tgz", "--", "oxygen-prototype-mcp"],
          env: {
            OXYGEN_MCP_URL: "https://192.0.2.10:8082/manage",
            OXYGEN_MCP_TOKEN: token,
            OXYGEN_MCP_WORKSPACE: "C:\\work\\静态 原型",
          },
        },
      },
    });
  });

  it("为 Codex 生成 TOML，并省略未设置的工作区", () => {
    const config = formatMcpClientConfig({
      client: "codex", system: "unix", manageUrl, token,
    });
    expect(config.split("\n")).toEqual([
      '[mcp_servers.oxygen-prototype]',
      'command = "npx"',
      'args = ["--yes", "--package=https://192.0.2.10:8082/manage/mcp-client/oxygen-prototype-mcp-' + connector.version + '.tgz", "--", "oxygen-prototype-mcp"]',
      '',
      '[mcp_servers.oxygen-prototype.env]',
      'OXYGEN_MCP_URL = "https://192.0.2.10:8082/manage"',
      'OXYGEN_MCP_TOKEN = "test-token"',
    ]);
  });
});
