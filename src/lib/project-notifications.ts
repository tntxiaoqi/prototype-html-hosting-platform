import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { DingTalkError, dingTalkManageUrl, isDingTalkConfigured, sendDingTalkUpdate } from "@/lib/dingtalk";
import { isNotificationEmailConfigured, NotificationEmailError, sendProjectUpdateEmail } from "@/lib/notification-email";
import { canViewProject } from "@/lib/project-permission";
import type { UserProfile } from "@/lib/types";

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 120;
const RETRY_DELAY_SECONDS = 20;
const IDLE_POLL_MS = 2_000;
const ERROR_POLL_MS = 15_000;

interface NotificationJob {
  project_id: string;
  user_id: string;
  version: number;
  project_name: string;
  attempts: number;
  status: "running" | "failed";
  claim_token: string;
}

type DeliveryStatus = "sent" | "skipped" | "queued" | "failed";
type NotificationChannel = "dingtalk" | "email";

declare global {
  var __prototypeNotificationWorkerStarted: boolean | undefined;
}

export async function enqueueProjectUpdateNotifications(
  client: PoolClient,
  projectId: string,
  version: number,
  projectName: string,
) {
  // 用户删除会先锁用户，再锁名下原型。发布时已锁原型，跳过正在删除的用户以避免锁顺序冲突。
  await client.query(
    `with followers as materialized (
       select f.project_id, f.user_id, f.followed_at, b.bound_at,
              case when u.notification_email is not null then u.notification_email_changed_at end as email_changed_at
         from project_follows f
         join users u on u.id = f.user_id and u.status = 'active' and not u.must_change_password
         left join user_dingtalk_bindings b on b.user_id = f.user_id
        where f.project_id = $1
        for key share of u skip locked
     )
     insert into project_update_notifications (project_id, user_id, version, project_name, followed_at, binding_at, channel)
     select f.project_id, f.user_id, $2, $3, f.followed_at, target.binding_at, target.channel
       from followers f
       cross join lateral (values
         ('dingtalk', f.bound_at),
         ('email', f.email_changed_at)
       ) as target(channel, binding_at)
      where target.binding_at is not null
     on conflict (project_id, user_id, version, channel) do nothing`,
    [projectId, version, projectName],
  );
}

async function claimNextNotification(channel: NotificationChannel) {
  const result = await query<NotificationJob>(
    `with next_job as (
       select project_id, user_id, version
         from project_update_notifications
        where channel = $4 and ((status = 'queued' and available_at <= now())
           or (status = 'running' and lease_until <= now()))
          and exists (select 1 from projects p where p.id = project_update_notifications.project_id and p.deleted_at is null)
        order by available_at, project_id, version, user_id
        limit 1 for update skip locked
     )
     update project_update_notifications jobs
        set status = case when attempts >= $1 then 'failed' else 'running' end,
            attempts = case when attempts >= $1 then attempts else attempts + 1 end,
            lease_until = case when attempts < $1 then clock_timestamp() + $2 * interval '1 second' end,
            claim_token = case when attempts < $1 then $3::uuid end
       from next_job n
      where jobs.project_id = n.project_id and jobs.user_id = n.user_id and jobs.version = n.version and jobs.channel = $4
     returning jobs.project_id, jobs.user_id, jobs.version, jobs.project_name, jobs.attempts, jobs.status, jobs.claim_token`,
    [MAX_ATTEMPTS, LEASE_SECONDS, randomUUID(), channel],
  );
  return result.rows[0];
}

async function getNotificationRecipient(client: PoolClient, job: NotificationJob, channel: NotificationChannel) {
  // 用户变更与关注操作都先锁用户，再锁项目。
  const user = await client.query<{ id: string; role: UserProfile["role"]; department_id: string }>(
    "select id, role, department_id from users where id = $1 and status = 'active' and not must_change_password for share",
    [job.user_id],
  );
  const follower = user.rows[0];
  if (!follower) return undefined;

  const project = await client.query<{ owner_id: string; department_id: string }>(
    "select owner_id, department_id from projects where id = $1 and deleted_at is null for share",
    [job.project_id],
  );
  const current = project.rows[0];
  if (!current) return undefined;

  const email = channel === "email";
  const recipient = await client.query<{ address: string }>(
    `select ${email ? "u.notification_email" : "b.ding_user_id"} as address
       from project_update_notifications n
       join project_follows f on f.project_id = n.project_id and f.user_id = n.user_id and f.followed_at = n.followed_at
       ${email
         ? "join users u on u.id = n.user_id and u.notification_email_changed_at = n.binding_at and u.notification_email is not null"
         : "join user_dingtalk_bindings b on b.user_id = n.user_id and b.bound_at = n.binding_at"}
      where n.project_id = $1 and n.version = $2 and n.user_id = $3 and n.claim_token = $4 and n.channel = $5
        and n.status = 'running' and n.lease_until > clock_timestamp()
      for share of n, f, ${email ? "u" : "b"}`,
    [job.project_id, job.version, job.user_id, job.claim_token, channel],
  );
  if (!recipient.rows[0]) return undefined;
  const canView = await canViewProject(
    { id: follower.id, role: follower.role, departmentId: follower.department_id },
    { id: job.project_id, ownerId: current.owner_id, departmentId: current.department_id },
    client,
  );
  return canView ? recipient.rows[0].address : undefined;
}

class NotificationRecipientChanged extends DingTalkError {
  constructor() {
    super("用户已无法接收此版本更新通知", false);
  }
}

async function deliverNotification(job: NotificationJob, channel: NotificationChannel, request: typeof fetch): Promise<DeliveryStatus> {
  const url = dingTalkManageUrl(`/projects/${encodeURIComponent(job.project_id)}/versions`);
  if (!url) return "failed";
  url.searchParams.set("version", String(job.version));
  const message = { projectName: job.project_name, version: job.version, url: url.toString() };

  try {
    if (channel === "email") {
      const delivery = await withTransaction(async (client) => {
        const target = await getNotificationRecipient(client, job, channel);
        if (!target) return null;
        const response = sendProjectUpdateEmail(target, message);
        void response.catch(() => undefined);
        return { response };
      });
      if (!delivery) return "skipped";
      await delivery.response;
    } else {
      const target = await withTransaction((client) => getNotificationRecipient(client, job, channel));
      if (!target) return "skipped";
      const guardedRequest: typeof fetch = async (input, options) => {
        const { response } = await withTransaction(async (client) => {
          if (await getNotificationRecipient(client, job, channel) !== target) throw new NotificationRecipientChanged();
          const response = request(input, options);
          void response.catch(() => undefined);
          // 将请求发出后立即释放数据库锁，避免等待远端响应。
          return { response };
        });
        return response;
      };
      await sendDingTalkUpdate(target, message, guardedRequest, request);
    }
    return "sent";
  } catch (error) {
    if (error instanceof NotificationRecipientChanged) return "skipped";
    if (error instanceof DingTalkError || error instanceof NotificationEmailError) {
      return error.retryable && job.attempts < MAX_ATTEMPTS ? "queued" : "failed";
    }
    throw error;
  }
}

async function processNextNotification(channel: NotificationChannel, request: typeof fetch) {
  const job = await claimNextNotification(channel);
  if (!job) return false;
  if (job.status === "failed") return true;

  const status = await deliverNotification(job, channel, request);
  const delaySeconds = status === "queued" ? RETRY_DELAY_SECONDS * 2 ** (job.attempts - 1) : null;
  await query(
    `update project_update_notifications
        set status = $5, lease_until = null, claim_token = null,
            available_at = coalesce(clock_timestamp() + $6::integer * interval '1 second', available_at)
      where project_id = $1 and version = $2 and user_id = $3 and claim_token = $4 and channel = $7
        and status = 'running' and lease_until > clock_timestamp()`,
    [job.project_id, job.version, job.user_id, job.claim_token, status, delaySeconds, channel],
  );
  return true;
}

export async function processNextProjectNotification(request: typeof fetch = fetch) {
  return isDingTalkConfigured() && processNextNotification("dingtalk", request);
}

export async function processNextProjectEmail() {
  return isNotificationEmailConfigured() && processNextNotification("email", fetch);
}

export function startProjectNotificationWorker() {
  if (globalThis.__prototypeNotificationWorkerStarted) return;
  if (!isDingTalkConfigured() && !isNotificationEmailConfigured()) return;
  globalThis.__prototypeNotificationWorkerStarted = true;

  async function poll(processNext: () => Promise<boolean>, channel: NotificationChannel) {
    let delay = IDLE_POLL_MS;
    try {
      if (await processNext()) delay = 0;
    } catch {
      console.error(channel === "email" ? "邮件更新通知工作进程暂时无法处理任务" : "钉钉更新通知工作进程暂时无法处理任务");
      delay = ERROR_POLL_MS;
    }
    setTimeout(() => void poll(processNext, channel), delay).unref();
  }

  if (isDingTalkConfigured()) void poll(processNextProjectNotification, "dingtalk");
  if (isNotificationEmailConfigured()) void poll(processNextProjectEmail, "email");
}
