import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { DingTalkError, dingTalkManageUrl, isDingTalkConfigured, sendDingTalkLink } from "@/lib/dingtalk";
import { canViewProject } from "@/lib/project-permission";
import type { UserProfile } from "@/lib/types";

const maxAttempts = 3;
const leaseSeconds = 120;

type DocumentEvent = {
  kind: "document_updated" | "document_deleted" | "document_version_deleted";
  projectId: string;
  documentId: string;
  documentName: string;
  version: number;
  actorId: string;
  actorName: string;
};

type DeliveryStatus = "sent" | "skipped" | "queued" | "failed";
type Job = {
  event_id: string;
  user_id: string;
  project_id: string;
  title: string;
  summary: string;
  viewer_url: string;
  attempts: number;
  status: "running" | "failed";
  claim_token: string;
};

declare global {
  var __documentNotificationWorkerStarted: boolean | undefined;
}

export async function enqueueDocumentNotification(client: PoolClient, event: DocumentEvent) {
  const { kind, projectId, documentId, documentName, version, actorName } = event;
  const isUpdate = kind === "document_updated";
  const activity = kind === "document_deleted" ? "删除了文档" : kind === "document_version_deleted" ? "删除了文档版本" : "发布了文档版本";
  const title = kind === "document_deleted" ? "文档已删除" : kind === "document_version_deleted" ? "文档版本已删除" : "关注的文档已更新";
  const viewerUrl = `/projects/${projectId}/documents${kind === "document_deleted" ? "" : `?document=${documentId}`}`;
  const summary = `${actorName} ${activity}「${documentName}」 V${version}。`;
  await client.query(
    `with recursive associated as (
       select department_id from projects where id = $1
       union select department_id from project_collaboration_departments where project_id = $1
     ), ancestors as (
       select d.id, d.parent_id from departments d join associated a on a.department_id = d.id
       union select d.id, d.parent_id from departments d join ancestors a on d.id = a.parent_id
     ), followers as (
       select user_id from project_document_follows where document_id = $2
       union select user_id from project_follows where project_id = $1 and not $3
     ), eligible as materialized (
       select u.id, p.name, b.bound_at, case when $3 then df.followed_at end as followed_at
         from followers f join projects p on p.id = $1
         join users u on u.id = f.user_id and u.status = 'active' and not u.must_change_password
         left join user_dingtalk_bindings b on b.user_id = u.id
         left join project_document_follows df on df.document_id = $2 and df.user_id = u.id
        where (not $3 or b.bound_at is not null) and (
          u.id = p.owner_id or u.role = 'super_admin'
          or exists (select 1 from project_access_requests r where r.project_id = p.id and r.requester_id = u.id and r.status = 'approved')
          or u.department_id in (select department_id from associated)
          or exists (select 1 from user_departments ud join associated d using (department_id) where ud.user_id = u.id)
          or (u.role = 'admin' and (
            exists (select 1 from admin_department_scopes s join ancestors a on a.id = s.department_id where s.admin_id = u.id)
            or (u.department_id in (select id from ancestors)
              and not exists (select 1 from admin_department_scopes s where s.admin_id = u.id))
          ))
        )
        for key share of u skip locked
     ), inbox as (
       insert into user_notifications (user_id, project_id, version, kind, document_event_id, project_name, title, summary, viewer_url)
       select id, $1, $4, $5, $6, name, $7, $8, $9 from eligible where not $3
       on conflict do nothing
     )
     insert into document_dingtalk_notifications (event_id, user_id, project_id, document_id, title, summary, viewer_url, binding_at, followed_at)
     select $6, id, $1, $2, $7, $8, $9, bound_at, followed_at from eligible where bound_at is not null
     on conflict (event_id, user_id) do nothing`,
    [projectId, documentId, isUpdate, version, kind, randomUUID(), title, summary, viewerUrl],
  );
}

async function claimJob() {
  const result = await query<Job>(
    `with next_job as (
       select event_id, user_id from document_dingtalk_notifications
        where ((status = 'queued' and available_at <= now()) or (status = 'running' and lease_until <= now()))
          and exists (select 1 from projects p where p.id = document_dingtalk_notifications.project_id and p.deleted_at is null)
        order by available_at, event_id, user_id limit 1 for update skip locked
     )
     update document_dingtalk_notifications n
        set status = case when attempts >= $1 then 'failed' else 'running' end,
            attempts = case when attempts >= $1 then attempts else attempts + 1 end,
            lease_until = case when attempts < $1 then clock_timestamp() + $2 * interval '1 second' end,
            claim_token = case when attempts < $1 then $3::uuid end
       from next_job j where n.event_id = j.event_id and n.user_id = j.user_id
     returning n.event_id, n.user_id, n.project_id, n.title, n.summary, n.viewer_url, n.attempts, n.status, n.claim_token`,
    [maxAttempts, leaseSeconds, randomUUID()],
  );
  return result.rows[0];
}

async function findRecipient(client: PoolClient, job: Job) {
  const { rows: [user] } = await client.query<{ id: string; role: UserProfile["role"]; department_id: string }>(
    "select id, role, department_id from users where id = $1 and status = 'active' and not must_change_password for share",
    [job.user_id],
  );
  if (!user) return undefined;
  const { rows: [project] } = await client.query<{ id: string; owner_id: string; department_id: string }>(
    "select id, owner_id, department_id from projects where id = $1 and deleted_at is null for share",
    [job.project_id],
  );
  if (!project || !await canViewProject(
    { id: user.id, role: user.role, departmentId: user.department_id },
    { id: project.id, ownerId: project.owner_id, departmentId: project.department_id },
    client,
  )) return undefined;
  const { rows: [binding] } = await client.query<{ ding_user_id: string }>(
    `select b.ding_user_id from document_dingtalk_notifications n
       join user_dingtalk_bindings b on b.user_id = n.user_id and b.bound_at = n.binding_at
      where n.event_id = $1 and n.user_id = $2 and n.claim_token = $3
        and n.status = 'running' and n.lease_until > clock_timestamp()
        and (n.followed_at is null or exists (
          select 1 from project_document_follows f join project_documents d on d.id = f.document_id
           where f.document_id = n.document_id and f.user_id = n.user_id and f.followed_at = n.followed_at and d.deleted_at is null
        ))
      for share of n, b`,
    [job.event_id, job.user_id, job.claim_token],
  );
  return binding?.ding_user_id;
}

class RecipientChanged extends DingTalkError {
  constructor() {
    super("用户已无法接收此文档通知", false);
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

export async function processNextDocumentNotification(request: typeof fetch = fetch) {
  if (!await isDingTalkConfigured()) return false;
  const job = await claimJob();
  if (!job) return false;
  if (job.status === "failed") return true;

  const status = await deliver(job, request);
  const retrySeconds = status === "queued" ? 20 * 2 ** (job.attempts - 1) : null;
  await query(
    `update document_dingtalk_notifications
        set status = $4, lease_until = null, claim_token = null,
            available_at = coalesce(clock_timestamp() + $5::integer * interval '1 second', available_at)
      where event_id = $1 and user_id = $2 and claim_token = $3 and status = 'running'`,
    [job.event_id, job.user_id, job.claim_token, status, retrySeconds],
  );
  return true;
}

export function startDocumentNotificationWorker() {
  if (globalThis.__documentNotificationWorkerStarted) return;
  globalThis.__documentNotificationWorkerStarted = true;

  async function poll() {
    let delay = 2_000;
    try {
      if (await processNextDocumentNotification()) delay = 0;
    } catch {
      console.error("钉钉文档通知工作进程暂时无法处理任务");
      delay = 15_000;
    }
    setTimeout(() => void poll(), delay).unref();
  }

  void poll();
}
