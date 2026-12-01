import { describe, expect, it } from "vitest";
import { isMcpAvailable } from "@/lib/mcp-availability";

describe("MCP deployment prerequisites", () => {
  const manage = "https://192.0.2.10:8082/manage";
  const viewer = "https://192.0.2.10:8443/manage";

  it("allows separate HTTPS origins on the same IP", () => {
    expect(isMcpAvailable(manage, viewer, true)).toBe(true);
  });

  it("requires a database, HTTPS and an isolated viewer origin", () => {
    expect(isMcpAvailable(manage, viewer, false)).toBe(false);
    expect(isMcpAvailable(manage, manage, true)).toBe(false);
    expect(isMcpAvailable(manage.replace("https", "http"), viewer, true)).toBe(false);
    expect(isMcpAvailable(manage, "invalid", true)).toBe(false);
  });
});
