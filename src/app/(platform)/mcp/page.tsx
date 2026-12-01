import { McpSettings } from "@/components/mcp-settings";
import styles from "@/components/mcp-settings.module.css";
import { env } from "@/lib/env";
import { mcpAvailable } from "@/lib/mcp-availability";

export default function McpPage() {
  return (
    <section className={`page-panel ${styles.panel}`}>
      <header className="page-panel-header">
        <h1 className="page-panel-title">MCP 接入</h1>
      </header>
      <McpSettings enabled={mcpAvailable} manageUrl={env.manageUrl} />
    </section>
  );
}
