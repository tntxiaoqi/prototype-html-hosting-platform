create table project_annotations (
  id uuid primary key,
  number bigint generated always as identity,
  project_id uuid not null references projects(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  author_name text not null,
  version integer not null check (version > 0),
  anchor jsonb not null,
  title text not null,
  text text not null,
  image_type text check (image_type in ('image/png', 'image/jpeg', 'image/webp')),
  image_bytes bytea,
  created_at timestamptz not null default now(),
  revision integer not null default 1,
  check ((image_type is null) = (image_bytes is null)),
  check (image_bytes is null or octet_length(image_bytes) between 1 and 10485760)
);

create index project_annotations_project_number on project_annotations (project_id, number);
