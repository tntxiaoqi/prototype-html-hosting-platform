create table project_responsibles (
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  assigned_at timestamptz not null default clock_timestamp(),
  assigned_by uuid references users(id) on delete set null,
  primary key (project_id, user_id)
);

create index project_responsibles_user_idx on project_responsibles (user_id, project_id);

alter table projects
  add column locked_version integer,
  add column locked_at timestamptz,
  add column locked_by uuid references users(id) on delete set null,
  add constraint projects_locked_version_positive check (locked_version is null or locked_version > 0);

create table project_lock_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  target_version integer not null check (target_version > 0),
  requested_by uuid not null references users(id) on delete restrict,
  requested_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled', 'rejected')),
  completed_at timestamptz,
  completed_by uuid references users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references users(id) on delete set null,
  rejected_at timestamptz,
  rejected_by uuid references users(id) on delete set null,
  rejection_reason text check (rejection_reason is null or char_length(rejection_reason) <= 200),
  check ((status = 'completed') = (completed_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((status = 'rejected') = (rejected_at is not null)),
  unique (id, project_id)
);

create unique index project_lock_requests_pending_unique on project_lock_requests(project_id)
  where status = 'pending';
create index project_lock_requests_project_idx on project_lock_requests(project_id, requested_at desc);
create index project_lock_requests_user_idx on project_lock_requests(requested_by, requested_at desc);

create table project_lock_request_confirmations (
  request_id uuid not null references project_lock_requests(id) on delete cascade,
  project_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  confirmed_at timestamptz,
  primary key (request_id, user_id),
  foreign key (request_id, project_id) references project_lock_requests(id, project_id) on delete cascade,
  check (status <> 'confirmed' or confirmed_at is not null),
  check (status <> 'rejected' or confirmed_at is null)
);

create index project_lock_request_confirmations_user_idx
  on project_lock_request_confirmations(user_id, status, request_id);

alter table user_notifications
  add column lock_request_id uuid references project_lock_requests(id) on delete cascade,
  drop constraint user_notifications_event_check,
  add constraint user_notifications_event_check check (
    (lock_request_id is null and (
      (kind = 'project_update' and version > 1 and document_event_id is null and annotation_id is null and access_request_id is null)
      or (kind in ('document_deleted', 'document_version_deleted') and version > 0 and document_event_id is not null and annotation_id is null and access_request_id is null)
      or (kind = 'annotation_mention' and version > 0 and document_event_id is null and annotation_id is not null and access_request_id is null)
      or (kind in ('access_request','access_approved','access_rejected','access_revoked') and version > 0 and access_request_id is not null and document_event_id is null and annotation_id is null)
    ))
  or (kind in ('lock_request', 'lock_succeeded', 'lock_rejected') and version > 0 and lock_request_id is not null
      and document_event_id is null and annotation_id is null and access_request_id is null)
  );

create unique index user_notifications_lock_key
  on user_notifications (lock_request_id, user_id, kind) where lock_request_id is not null;
