create table user_dingtalk_bindings (
  user_id uuid primary key references users(id) on delete cascade,
  ding_user_id text not null unique,
  ding_union_id text not null unique,
  display_name text not null,
  bound_at timestamptz not null default clock_timestamp()
);

create table project_follows (
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  followed_at timestamptz not null default clock_timestamp(),
  primary key (project_id, user_id)
);

create index project_follows_user_idx on project_follows (user_id, project_id);

create table project_update_notifications (
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  version integer not null check (version > 1),
  project_name text not null,
  followed_at timestamptz not null,
  binding_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz,
  claim_token uuid,
  primary key (project_id, user_id, version),
  check ((status = 'running') = (lease_until is not null and claim_token is not null))
);

create index project_update_notifications_pending_idx
  on project_update_notifications (available_at, lease_until) where status in ('queued', 'running');

create index project_update_notifications_user_idx on project_update_notifications (user_id);
