import "server-only";

import { randomUUID } from "node:crypto";
import { accessApprovers } from "@/lib/access-notifications";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { DingTalkError, dingTalkManageUrl, isDingTalkConfigured, sendDingTalkLink } from "@/lib/dingtalk";

const maxAttempts = 3;
const leaseSeconds = 120;
type DeliveryStatus = "sent" | "skipped" | "queued" | "failed";
type Job = {
  kind: string;
  notification_id: string;
  title: string;
  summary: string;
  viewer_url: string;
  attempts: number;
  status: "running" | "failed";
  claim_token: string;
};

declare global {
  var __inboxDeliveryWorkerStarted: boolean | undefined;
}

async function claimJob() {
  const { rows } = await query<Job>(
    `with next_job as (
       select notification_id from inbox_dingtalk_jobs
        where (status = 'queued' and available_at <= now()) or (status = 'running' and lease_until <= now())
        order by available_at, notification_id limit 1 for update skip locked
     )
     update inbox_dingtalk_jobs jobs
        set status = case when jobs.attempts >= $1 then 'failed' else 'running' end,
            attempts = case when jobs.attempts >= $1 then jobs.attempts else jobs.attempts + 1 end,
            lease_until = case when jobs.attempts < $1 then clock_timestamp() + $2 * interval '1 second' end,
            claim_token = case when jobs.attempts < $1 then $3::uuid end
       from next_job j join user_notifications n on n.id = j.notification_id
      where jobs.notification_id = j.notification_id
     returning jobs.notification_id, n.kind, n.title, n.summary, n.viewer_url, jobs.attempts, jobs.status, jobs.claim_token`,
    [maxAttempts, leaseSeconds, randomUUID()],
  );
  return rows[0];
}

async function findRecipient(client: PoolClient, job: Job) {
  const annotation = job.kind === "annotation_mention";
  const locking = job.kind === "lock_request" || job.kind === "lock_succeeded" || job.kind === "lock_rejected";
  const eventJoin = annotation
    ? "join project_annotations e on e.id = n.annotation_id and e.project_id = p.id and e.deleted_at is null"
    : locking
    ? `join project_lock_requests e on e.id = n.lock_request_id and e.project_id = p.id
        and ((n.kind = 'lock_request' and e.status = 'pending')
          or (n.kind = 'lock_succeeded' and e.status = 'completed')
          or (n.kind = 'lock_rejected' and e.status = 'rejected'))
        join project_lock_request_confirmations c on c.request_id = e.id and c.project_id = e.project_id
          and c.user_id = n.user_id
          and (
            (n.kind = 'lock_request' and c.status = 'pending')
            or n.kind = 'lock_rejected'
            or (n.kind = 'lock_succeeded' and c.status in ('confirmed', 'rejected'))
          )`
    : `join project_access_requests e on e.id = n.access_request_id and e.project_id = p.id
        and ((n.kind = 'access_request' and e.status = 'pending')
          or (n.user_id = e.requester_id and n.kind = 'access_' || e.status))`;
  const { rows } = await client.query<{ ding_user_id: string; user_id: string; project_id: string }>(
    `select b.ding_user_id, n.user_id, n.project_id from inbox_dingtalk_jobs jobs
       join user_notifications n on n.id = jobs.notification_id
       join users u on u.id = n.user_id and u.status = 'active'
       join user_dingtalk_bindings b on b.user_id = u.id and b.bound_at = jobs.binding_at
       join projects p on p.id = n.project_id and p.deleted_at is null
       ${eventJoin}
      where jobs.notification_id = $1 and jobs.claim_token = $2
        and jobs.status = 'running' and jobs.lease_until > clock_timestamp()
       for share of jobs, n, u, b, p, e${locking ? ", c" : ""}`,
    [job.notification_id, job.claim_token],
  );
  const recipient = rows[0];
  if (recipient && job.kind === "access_request" &&
      !(await accessApprovers(recipient.project_id, client)).includes(recipient.user_id)) return undefined;
  return recipient?.ding_user_id;
}

class RecipientChanged extends DingTalkError {
  constructor() {
    super("用户已无法接收此通知", false);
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

export async function processNextInboxDelivery(request: typeof fetch = fetch) {
  if (!await isDingTalkConfigured()) return false;
  const job = await claimJob();
  if (!job) return false;
  if (job.status === "failed") return true;

  const status = await deliver(job, request);
  const retrySeconds = status === "queued" ? 20 * 2 ** (job.attempts - 1) : null;
  await query(
    `update inbox_dingtalk_jobs
        set status = $3, lease_until = null, claim_token = null,
            available_at = coalesce(clock_timestamp() + $4::integer * interval '1 second', available_at)
      where notification_id = $1 and claim_token = $2 and status = 'running'`,
    [job.notification_id, job.claim_token, status, retrySeconds],
  );
  return true;
}

export function startInboxDeliveryWorker() {
  if (globalThis.__inboxDeliveryWorkerStarted) return;
  globalThis.__inboxDeliveryWorkerStarted = true;

  async function poll() {
    let delay = 2_000;
    try {
      if (await processNextInboxDelivery()) delay = 0;
    } catch {
      console.error("钉钉站内信通知工作进程暂时无法处理任务");
      delay = 15_000;
    }
    setTimeout(() => void poll(), delay).unref();
  }

  void poll();
}
