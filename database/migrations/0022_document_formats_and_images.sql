alter table project_document_versions
  add column format text not null default 'markdown',
  add column external_url text,
  add constraint project_document_version_format_check check (
    (format = 'markdown' and external_url is null)
    or (format = 'link' and external_url is not null and markdown = '')
  );

create table project_document_images (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  bytes bytea not null check (octet_length(bytes) between 1 and 5242880),
  attached boolean not null default false,
  created_at timestamptz not null default now()
);

create index project_document_images_pending_idx on project_document_images (created_at) where not attached;

create table project_document_version_images (
  document_id uuid not null,
  version integer not null,
  image_id uuid not null references project_document_images(id) on delete cascade,
  primary key (document_id, version, image_id),
  foreign key (document_id, version) references project_document_versions(document_id, version) on delete cascade
);

create index project_document_version_images_image_idx on project_document_version_images(image_id);
