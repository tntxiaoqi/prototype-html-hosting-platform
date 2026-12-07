import { Building2, ShieldCheck, UserRound } from "lucide-react";
import { NotificationEmailForm } from "@/components/notification-email-form";
import { requireUser } from "@/lib/auth";
import { withBasePath } from "@/lib/app-path";
import { dingTalkBindingMessages, getDingTalkBinding, isDingTalkBindingAvailable } from "@/lib/dingtalk-binding";
import { query } from "@/lib/db";
import { isDemoMode } from "@/lib/env";
import { isNotificationEmailConfigured } from "@/lib/notification-email";
import styles from "./profile.module.css";

type ProfilePageProps = { searchParams: Promise<{ dingtalk?: string | string[] }> };

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const [binding, email, available] = await Promise.all([
    getDingTalkBinding(user.id),
    isDemoMode ? null : query<{ notification_email: string | null }>(
      "select notification_email from users where id = $1",
      [user.id],
    ).then(({ rows }) => rows[0]?.notification_email ?? null),
    isDingTalkBindingAvailable(),
  ]);
  const result = typeof params.dingtalk === "string" && Object.hasOwn(dingTalkBindingMessages, params.dingtalk)
    ? params.dingtalk as keyof typeof dingTalkBindingMessages : undefined;
  const success = result === "bound" || result === "unbound";
  const role = user.role === "super_admin" ? "超级管理员" : user.role === "admin" ? "管理员" : "普通用户";

  return (
    <section className="page-panel account-panel">
      <header className="page-panel-header">
        <h1 className="page-panel-title">个人资料</h1>
      </header>
      <div className={`page-panel-body ${styles.body}`}>
        <div>
          <div className="profile-summary">
            <span className="profile-avatar">{user.name.slice(0, 1)}</span>
            <div><h2>{user.name}</h2><p>{user.account}</p></div>
          </div>
          <dl className="profile-details">
            <div><dt><UserRound size={16} />账号</dt><dd>{user.account}</dd></div>
            <div><dt><Building2 size={16} />所属部门</dt><dd>{user.departmentName}</dd></div>
            <div><dt><ShieldCheck size={16} />账号角色</dt><dd>{role}</dd></div>
          </dl>
        </div>

        <section className={styles.settings} aria-labelledby="email-heading">
          <header className={styles.heading}>
            <h2 id="email-heading">邮件通知</h2>
            <p>保存邮箱后，关注的原型发布新版时会发送邮件。清空并保存可停止邮件通知。</p>
          </header>
          {isDemoMode ? <p className={styles.message}>演示模式暂不支持邮件通知。</p> : (
            <NotificationEmailForm email={email ?? ""} configured={isNotificationEmailConfigured()} className={styles.emailForm} />
          )}
        </section>

        <section className={styles.settings} aria-labelledby="dingtalk-heading">
          <header className={styles.heading}>
            <h2 id="dingtalk-heading">钉钉通知</h2>
            <p>绑定企业钉钉后，关注的原型发布新版本时会收到工作通知。</p>
          </header>
          {result ? (
            <p className={success ? styles.message : "field-error"} role={success ? "status" : "alert"}>
              {dingTalkBindingMessages[result]}
            </p>
          ) : null}
          {binding ? (
            <div className={styles.binding}>
              <span>已绑定 <strong>{binding.display_name}</strong></span>
              {binding.can_unbind ? (
                <form method="post" action={withBasePath("/api/dingtalk/unbind")}>
                  <button className="ui-button ui-button-danger" type="submit">解除绑定</button>
                </form>
              ) : (
                <span className={styles.message}>{dingTalkBindingMessages.password_required}</span>
              )}
            </div>
          ) : available ? (
            <form method="post" action={withBasePath("/api/dingtalk/bind")}>
              <button className="ui-button ui-button-primary" type="submit">绑定钉钉</button>
            </form>
          ) : (
            <p className={styles.message}>{dingTalkBindingMessages.unavailable}</p>
          )}
        </section>
      </div>
    </section>
  );
}
