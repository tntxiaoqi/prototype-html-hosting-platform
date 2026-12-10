import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { projectReviewPath } from "@/lib/app-path";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { DingTalkError, dingTalkManageUrl, isDingTalkConfigured, sendDingTalkLink } from "@/lib/dingtalk";

const maxAttempts = 3;
const leaseSeconds = 120;
type DeliveryStatus = "sent" | "skipped" | "queued" | "failed";
type Job = {
  notification_id: string;
  title: string;
  summary: string;
  viewer_url: string;
  attempts: number;
  status: "running" | "failed";
  claim_token: string;
};

declare global {
  var __annotationMentionWorkerStarted: boolean | undefined;
}

export async function createAnnotationMentionNotifications(client: PoolClient | undefined, event: {
  projectId: string;
  annotationId: string;
  version: number;
  recipients: string[];
}) {
  const { projectId, annotationId, version, recipients } = event;
  if (!recipients.length) return;
  const kind = "annotation_mention";
  const projectName = "团队批注";
  const title = "你在批注中被提及";
  const summary = "有人在团队批注中 @ 了你，点击查看。";
  const viewerUrl = projectReviewPath(projectId, version, annotationId);
  if (!client) {
    for (const userId of recipients) {
      if (demoStore.annotationNotifications.some((entry) =>
        entry.userId === userId && entry.annotationId === annotationId && entry.notification.projectId === projectId)) continue;
      demoStore.annotationNotifications.unshift({
        userId, annotationId,
        notification: {
          id: randomUUID(), kind, projectId, version, projectName, title, summary, viewerUrl,
          createdAt: new Date().toISOString(), readAt: null,
        },
      });
    }
    return;
  }
  await client.query(
    `with inbox as (
       insert into user_notifications (user_id, project_id, version, kind, annotation_id, project_name, title, summary, viewer_url)
       select u.id, $1, $3, 'annotation_mention', $2, $4, $5, $6, $7
         from users u where u.id = any($8::uuid[]) and u.status = 'active'
       on conflict (user_id, project_id, annotation_id) where annotation_id is not null do nothing
       returning id, user_id
     )
     insert into annotation_mention_dingtalk_jobs (notification_id, binding_at)
     select i.id, b.bound_at from inbox i join user_dingtalk_bindings b on b.user_id = i.user_id`,
    [projectId, annotationId, version, projectName, title, summary, viewerUrl, recipients],
  );
}

async function claimJob() {
  const { rows } = await query<Job>(
    `with next_job as (
       select notification_id from annotation_mention_dingtalk_jobs
        where (status = 'queued' and available_at <= now()) or (status = 'running' and lease_until <= now())
        order by available_at, notification_id limit 1 for update skip locked
     )
     update annotation_mention_dingtalk_jobs jobs
        set status = case when jobs.attempts >= $1 then 'failed' else 'running' end,
            attempts = case when jobs.attempts >= $1 then jobs.attempts else jobs.attempts + 1 end,
            lease_until = case when jobs.attempts < $1 then clock_timestamp() + $2 * interval '1 second' end,
            claim_token = case when jobs.attempts < $1 then $3::uuid end
       from next_job j join user_notifications n on n.id = j.notification_id
      where jobs.notification_id = j.notification_id
     returning jobs.notification_id, n.title, n.summary, n.viewer_url, jobs.attempts, jobs.status, jobs.claim_token`,
    [maxAttempts, leaseSeconds, randomUUID()],
  );
  return rows[0];
}

async function findRecipient(client: PoolClient, job: Job) {
  const { rows } = await client.query<{ ding_user_id: string }>(
    `select b.ding_user_id from annotation_mention_dingtalk_jobs jobs
       join user_notifications n on n.id = jobs.notification_id
       join users u on u.id = n.user_id and u.status = 'active'
       join user_dingtalk_bindings b on b.user_id = u.id and b.bound_at = jobs.binding_at
       join projects p on p.id = n.project_id and p.deleted_at is null
       join project_annotations a on a.id = n.annotation_id and a.project_id = p.id and a.deleted_at is null
      where jobs.notification_id = $1 and jobs.claim_token = $2
        and jobs.status = 'running' and jobs.lease_until > clock_timestamp()
      for share of jobs, n, u, b, p, a`,
    [job.notification_id, job.claim_token],
  );
  return rows[0]?.ding_user_id;
}

class RecipientChanged extends DingTalkError {
  constructor() {
    super("用户已无法接收此批注提醒", false);
  }
}

async function deliver(job: Job, request: typeof fetch): Promise<DeliveryStatus> {
  const url = dingTalkManageUrl(job.viewer_url);
  if (!url) return "failed";
  const target = await withTransaction((client) => findRecipient(client, job));
  if (!target) return "skipped";

  const guardedRequest: typeof fetch = async (input, options) => {
    const { response } = await withTransaction(async (client) => {
      if (await findRecipient(client, job) !== target) throw new RecipientChanged();
      const response = request(input, options);
      void response.catch(() => undefined);
      return { response };
    });
    return response;
  };
  try {
    await sendDingTalkLink(target, { title: job.title, text: job.summary, url: url.href }, guardedRequest, request);
    return "sent";
  } catch (error) {
    if (error instanceof RecipientChanged) return "skipped";
    if (error instanceof DingTalkError) return error.retryable && job.attempts < maxAttempts ? "queued" : "failed";
    throw error;
  }
}

export async function processNextAnnotationMention(request: typeof fetch = fetch) {
  if (!await isDingTalkConfigured()) return false;
  const job = await claimJob();
  if (!job) return false;
  if (job.status === "failed") return true;

  const status = await deliver(job, request);
  const retrySeconds = status === "queued" ? 20 * 2 ** (job.attempts - 1) : null;
  await query(
    `update annotation_mention_dingtalk_jobs
        set status = $3, lease_until = null, claim_token = null,
            available_at = coalesce(clock_timestamp() + $4::integer * interval '1 second', available_at)
      where notification_id = $1 and claim_token = $2 and status = 'running'`,
    [job.notification_id, job.claim_token, status, retrySeconds],
  );
  return true;
}

export function startAnnotationMentionWorker() {
  if (globalThis.__annotationMentionWorkerStarted) return;
  globalThis.__annotationMentionWorkerStarted = true;

  async function poll() {
    let delay = 2_000;
    try {
      if (await processNextAnnotationMention()) delay = 0;
    } catch {
      console.error("钉钉批注提醒工作进程暂时无法处理任务");
      delay = 15_000;
    }
    setTimeout(() => void poll(), delay).unref();
  }

  void poll();
}
