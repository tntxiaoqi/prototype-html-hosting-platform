alter table user_notifications
  add column document_event_id uuid,
  drop constraint user_notifications_kind_check,
  drop constraint user_notifications_version_check,
  drop constraint user_notifications_user_id_project_id_version_kind_key,
  add constraint user_notifications_event_check check (
    (kind = 'project_update' and version > 1 and document_event_id is null)
    or (kind in ('document_deleted', 'document_version_deleted') and version > 0 and document_event_id is not null)
  );

create unique index user_notifications_project_update_key
  on user_notifications (user_id, project_id, version, kind) where kind = 'project_update';
create unique index user_notifications_document_event_key
  on user_notifications (user_id, document_event_id) where document_event_id is not null;

create table document_dingtalk_notifications (
  event_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  document_id uuid not null references project_documents(id) on delete cascade,
  title text not null,
  summary text not null,
  viewer_url text not null,
  binding_at timestamptz not null,
  followed_at timestamptz,
  status text not null default 'queued' check (status in ('queued', 'running', 'sent', 'skipped', 'failed')),
  available_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz,
  claim_token uuid,
  attempts integer not null default 0 check (attempts >= 0),
  primary key (event_id, user_id)
);

create index document_dingtalk_notifications_queued_idx on document_dingtalk_notifications (available_at)
  where status = 'queued';
create index document_dingtalk_notifications_running_idx on document_dingtalk_notifications (lease_until)
  where status = 'running';
create index document_dingtalk_notifications_user_idx on document_dingtalk_notifications (user_id);
create index document_dingtalk_notifications_project_idx on document_dingtalk_notifications (project_id);
create index document_dingtalk_notifications_document_idx on document_dingtalk_notifications (document_id);
