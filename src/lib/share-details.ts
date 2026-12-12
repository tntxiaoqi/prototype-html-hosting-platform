import type { PrototypeProject } from "@/lib/types";
import { toDatetimeLocalValue } from "@/lib/datetime-local";

export function projectShareSettings(project: PrototypeProject) {
  return {
    shareCode: project.shareCode,
    shareEnabled: project.shareEnabled,
    shareExpiresAt: project.shareExpiresAt,
    shareHasPassword: project.shareHasPassword,
    sharePassword: project.sharePassword ?? null,
  };
}

export type ProjectShareSettings = ReturnType<typeof projectShareSettings>;

export function changedProjectShareSettings(project: PrototypeProject, enabled: boolean, expiresAt: string, password: string | null) {
  return {
    ...(enabled !== project.shareEnabled ? { shareEnabled: enabled } : {}),
    ...(expiresAt !== toDatetimeLocalValue(project.shareExpiresAt)
      ? { shareExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null }
      : {}),
    ...(enabled && password !== null ? { sharePassword: password } : {}),
  };
}

export function formatShareDetails(
  project: Pick<PrototypeProject, "name" | "shareExpiresAt" | "sharePassword">,
  shareUrl: string,
  label = "原型名称",
) {
  const lines = [`${label}：${project.name}`, `分享链接：${shareUrl}`];
  if (project.shareExpiresAt) {
    lines.push(`截止时间：${new Date(project.shareExpiresAt).toLocaleString("zh-CN", { hour12: false })}`);
  }
  if (project.sharePassword) lines.push(`访问密码：${project.sharePassword}`);
  return lines.join("\n");
}
