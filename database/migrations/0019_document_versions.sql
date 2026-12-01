create table project_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  name_key text not null,
  current_version integer,
  last_version integer not null default 0 check (last_version >= 0),
  deleted_at timestamptz,
  check (current_version is null or current_version between 1 and last_version),
  check (deleted_at is null or current_version is null)
);

create unique index project_documents_active_name_idx
  on project_documents (project_id, name_key) where deleted_at is null;

create table project_document_versions (
  document_id uuid not null references project_documents(id) on delete cascade,
  version integer not null check (version > 0),
  name text not null,
  kind text not null check (kind in ('product', 'technical', 'interaction', 'test', 'other')),
  tags text[] not null default '{}',
  markdown text not null check (octet_length(markdown) <= 1048576),
  edited_by uuid references users(id) on delete set null,
  edited_by_name text not null,
  edited_at timestamptz not null default now(),
  primary key (document_id, version)
);

alter table project_documents add constraint project_documents_current_version_fkey
  foreign key (id, current_version) references project_document_versions (document_id, version)
  deferrable initially deferred;

create index project_document_versions_tags_idx on project_document_versions using gin (tags);

create table project_document_follows (
  document_id uuid not null references project_documents(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  followed_at timestamptz not null default now(),
  primary key (document_id, user_id)
);

create index project_document_follows_user_idx on project_document_follows (user_id, document_id);

create table project_document_deletions (
  id bigint generated always as identity primary key,
  document_id uuid not null references project_documents(id) on delete cascade,
  version integer not null check (version > 0),
  document_name text not null,
  whole_document boolean not null,
  deleted_by uuid references users(id) on delete set null,
  deleted_by_name text not null,
  deleted_at timestamptz not null default now()
);

create index project_document_deletions_document_idx on project_document_deletions (document_id, deleted_at desc);
