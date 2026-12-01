alter table projects
  add column current_version integer not null default 1 check (current_version > 0),
  add column version_uploaded_at timestamptz not null default now(),
  add column version_uploaded_by text not null default '未知人员',
  add column analysis_enabled boolean not null default false;

with latest_file_event as (
  select distinct on (project_id) project_id, user_id, created_at
    from platform_events
   where project_id is not null and event_type in ('upload', 'update')
   order by project_id, created_at desc, id desc
), baseline as (
  select p.id, coalesce(e.created_at, p.created_at) as uploaded_at,
         coalesce(actor.name, owner.name) as uploaded_by
    from projects p join users owner on owner.id = p.owner_id
    left join latest_file_event e on e.project_id = p.id
    left join users actor on actor.id = e.user_id
)
update projects p
   set version_uploaded_at = baseline.uploaded_at, version_uploaded_by = baseline.uploaded_by
  from baseline where baseline.id = p.id;

create table project_version_archives (
  project_id uuid not null references projects(id) on delete cascade,
  version integer not null check (version > 0),
  uploaded_at timestamptz not null,
  uploaded_by text not null,
  html_path text not null,
  file_size bigint not null check (file_size > 0),
  preview_path text,
  preview_size bigint not null check (preview_size >= 0),
  primary key (project_id, version)
);

create table project_version_analyses (
  project_id uuid not null references projects(id) on delete cascade,
  version integer not null check (version > 1),
  status text not null check (status in ('disabled', 'unconfigured', 'queued', 'running', 'completed', 'failed')),
  report jsonb,
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  claim_token uuid,
  primary key (project_id, version)
);

create index project_version_analyses_pending_idx
    on project_version_analyses (available_at, lease_until)
 where status in ('queued', 'running');

create view project_storage_usage as
  select p.id as project_id, p.owner_id, p.department_id, p.file_size + p.preview_size as storage_bytes
    from projects p
  union all
  select p.id, p.owner_id, p.department_id, a.file_size + a.preview_size
    from project_version_archives a join projects p on p.id = a.project_id;
