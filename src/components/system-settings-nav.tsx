import Link from "next/link";
import styles from "./ai-assistant-settings.module.css";

export function SystemSettingsNav({ selected }: { selected: "ai-assistant" | "dingtalk" }) {
  return (
    <nav className={styles.actions} aria-label="系统配置">
      <Link className={selected === "ai-assistant" ? "ui-button ui-button-primary" : "ui-button"}
        href="/admin/system-settings" aria-current={selected === "ai-assistant" ? "page" : undefined}>AI 助手配置</Link>
      <Link className={selected === "dingtalk" ? "ui-button ui-button-primary" : "ui-button"}
        href="/admin/system-settings?tab=dingtalk" aria-current={selected === "dingtalk" ? "page" : undefined}>钉钉配置</Link>
    </nav>
  );
}
