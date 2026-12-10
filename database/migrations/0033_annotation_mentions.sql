alter table project_annotations
  add column mentions jsonb not null default '[]' check (jsonb_typeof(mentions) = 'array');

alter table user_notifications
  add column annotation_id uuid,
  drop constraint user_notifications_event_check,
  add constraint user_notifications_event_check check (
    (kind = 'project_update' and version > 1 and document_event_id is null and annotation_id is null)
    or (kind in ('document_deleted', 'document_version_deleted') and version > 0 and document_event_id is not null and annotation_id is null)
    or (kind = 'annotation_mention' and version > 0 and document_event_id is null and annotation_id is not null)
  );

create unique index user_notifications_annotation_mention_key
  on user_notifications (user_id, project_id, annotation_id) where annotation_id is not null;

create table annotation_mention_dingtalk_jobs (
  notification_id uuid primary key references user_notifications(id) on delete cascade,
  binding_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'sent', 'skipped', 'failed')),
  available_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz,
  claim_token uuid,
  attempts integer not null default 0 check (attempts >= 0)
);

create index annotation_mention_dingtalk_jobs_queued_idx on annotation_mention_dingtalk_jobs (available_at)
  where status = 'queued';
create index annotation_mention_dingtalk_jobs_running_idx on annotation_mention_dingtalk_jobs (lease_until)
  where status = 'running';
