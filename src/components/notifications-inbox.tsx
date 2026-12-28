"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { useState } from "react";
import { withBasePath } from "@/lib/app-path";
import type { NotificationPage, UserNotification } from "@/lib/user-notifications";

const dateFormatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });

export function NotificationsInbox({ initial }: { initial: NotificationPage }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function markRead(item?: UserNotification) {
    const endpoint = item ? `/api/notifications/${item.id}` : "/api/notifications";
    const response = await fetch(withBasePath(endpoint), item ? { method: "PATCH" } : {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (!response.ok) throw new Error("无法更新消息状态");
    const { unreadCount } = await response.json() as { unreadCount: number };
    const readAt = new Date().toISOString();
    setData((current) => ({
      ...current,
      unreadCount,
      notifications: current.notifications.map((entry) =>
        !entry.readAt && (!item || entry.id === item.id) ? { ...entry, readAt } : entry),
    }));
    window.dispatchEvent(new Event("notifications-read"));
  }

  async function markAllRead() {
    if (busy || openingId) return;
    setBusy(true);
    setError("");
    try {
      await markRead();
    } catch {
      setError("暂时无法更新消息状态，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (busy || openingId || !data.nextCursor) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(withBasePath(`/api/notifications?cursor=${encodeURIComponent(data.nextCursor)}`), { cache: "no-store" });
      if (!response.ok) throw new Error("无法加载消息");
      const page = await response.json() as NotificationPage;
      setData((current) => ({ ...page, notifications: [...current.notifications, ...page.notifications] }));
    } catch {
      setError("暂时无法加载更多消息，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function openNotification(item: UserNotification) {
    if (busy || openingId) return;
    setOpeningId(item.id);
    setError("");
    try {
      if (!item.readAt) await markRead(item);
      if (item.kind === "annotation_mention") window.location.assign(withBasePath(item.viewerUrl));
      else router.push(item.viewerUrl);
    } catch {
      setError("暂时无法更新消息状态，请重试。");
    } finally {
      setOpeningId(null);
    }
  }

  async function respondLock(item: UserNotification, action: "confirm" | "reject") {
    const requestId = new URL(item.viewerUrl, window.location.origin).searchParams.get("lockRequest");
    if (!requestId) return;
    setOpeningId(item.id);
    setError("");
    try {
      const response = await fetch(withBasePath(`/api/projects/${encodeURIComponent(item.projectId)}/lock-requests/${encodeURIComponent(requestId)}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "处理失败");
      setData((current) => ({
        ...current,
        notifications: current.notifications.map((entry) => entry.id === item.id
          ? { ...entry, readAt: new Date().toISOString() } : entry),
      }));
      window.dispatchEvent(new Event("notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "处理失败，请重试。");
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <section className="page-panel account-panel">
      <header className="page-panel-header">
        <h1 className="page-panel-title">站内信</h1>
        <button className="ui-button" type="button" disabled={!data.unreadCount || busy || Boolean(openingId)} onClick={() => void markAllRead()}>
          <CheckCheck size={15} aria-hidden="true" />全部已读
        </button>
      </header>
      <div className="page-panel-body notifications-list">
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        {!data.notifications.length ? <div className="empty-state"><Bell size={28} aria-hidden="true" /><p>暂无站内信</p></div> : (
          <ul className="notifications-items">
            {data.notifications.map((item) => (
              <li className={`notification-item${item.readAt ? "" : " is-unread"}`} key={item.id}>
                <div className="notification-item-main">
                  <span className="notification-dot" role="img" aria-label={item.readAt ? "已读" : "未读"} />
                  <div>
                    <h2>{item.title}</h2>
                    <p>{item.summary}</p>
                    <time dateTime={item.createdAt}>{dateFormatter.format(new Date(item.createdAt))}</time>
                  </div>
                </div>
                {item.kind === "lock_request" && !item.readAt ? (
                  <div className="notification-actions">
                    <button className="ui-button ui-button-sm ui-button-primary" type="button" disabled={Boolean(openingId)} onClick={() => void respondLock(item, "confirm")}>确认</button>
                    <button className="ui-button ui-button-sm" type="button" disabled={Boolean(openingId)} onClick={() => void respondLock(item, "reject")}>拒绝</button>
                  </div>
                ) : null}
                <Link
                  className="ui-button ui-button-sm"
                  href={item.viewerUrl}
                  prefetch={false}
                  aria-label={item.kind?.startsWith("access_") ? `查看申请 ${item.projectName}`
                    : item.kind === "annotation_mention" ? "查看批注" : `查看 ${item.projectName} V${item.version}`}
                  onNavigate={(event) => {
                    if (item.readAt && item.kind !== "annotation_mention") return;
                    event.preventDefault();
                    void openNotification(item);
                  }}
                >
                  {item.kind?.startsWith("access_") ? "查看申请" : item.kind === "annotation_mention" ? "查看批注" : "查看原型"}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data.nextCursor ? (
          <button className="ui-button notification-more" type="button" disabled={busy || Boolean(openingId)} onClick={() => void loadMore()}>
            加载更多
          </button>
        ) : null}
      </div>
    </section>
  );
}
