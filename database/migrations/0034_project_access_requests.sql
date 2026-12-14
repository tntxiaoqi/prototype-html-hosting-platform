create table project_access_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  requester_id uuid not null references users(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 200),
  status text not null default 'pending' check (status in ('pending','approved','rejected','revoked')),
  created_at timestamptz not null default clock_timestamp(),
  decided_by uuid references users(id) on delete set null,
  decided_by_name text,
  decided_at timestamptz,
  rejection_reason text check (char_length(rejection_reason) <= 200),
  revoked_by uuid references users(id) on delete set null,
  revoked_by_name text,
  revoked_at timestamptz,
  check ((status = 'pending') = (decided_at is null)),
  check ((status = 'revoked') = (revoked_at is not null))
);

create unique index project_access_requests_active on project_access_requests (project_id, requester_id)
  where status in ('pending','approved');
create index project_access_requests_latest on project_access_requests (requester_id, project_id, created_at desc, id desc);
create index project_access_requests_project on project_access_requests (project_id, created_at desc);

alter table user_notifications
  add column access_request_id uuid references project_access_requests(id) on delete cascade,
  drop constraint user_notifications_event_check,
  add constraint user_notifications_event_check check (
    (access_request_id is null and (
      (kind = 'project_update' and version > 1 and document_event_id is null and annotation_id is null)
      or (kind in ('document_deleted','document_version_deleted') and version > 0 and document_event_id is not null and annotation_id is null)
      or (kind = 'annotation_mention' and version > 0 and document_event_id is null and annotation_id is not null)
    )) or (kind in ('access_request','access_approved','access_rejected','access_revoked')
      and version > 0 and access_request_id is not null and document_event_id is null and annotation_id is null)
  );

create unique index user_notifications_access_key on user_notifications (access_request_id, user_id, kind)
  where access_request_id is not null;

-- Both kinds use the same inbox-based queue, binding checks and retry policy.
alter table annotation_mention_dingtalk_jobs rename to inbox_dingtalk_jobs;
