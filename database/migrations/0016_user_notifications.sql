create table user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  version integer not null check (version > 1),
  kind text not null default 'project_update' check (kind = 'project_update'),
  project_name text not null,
  title text not null,
  summary text not null,
  viewer_url text not null,
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, project_id, version, kind)
);

create index user_notifications_unread_idx on user_notifications (user_id) where read_at is null;
create index user_notifications_user_created_idx on user_notifications (user_id, created_at desc, id desc);
create index user_notifications_project_idx on user_notifications (project_id);
