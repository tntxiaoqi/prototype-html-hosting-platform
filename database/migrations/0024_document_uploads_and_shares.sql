alter table project_document_versions
  drop constraint project_document_version_format_check,
  add column description text not null default '' check (char_length(description) <= 500),
  add column html text check (octet_length(html) <= 1048576),
  add column image_id uuid references project_document_images(id) deferrable initially deferred,
  add constraint project_document_version_format_check check (
    (format = 'markdown' and external_url is null and description = '' and html is null and image_id is null)
    or (format = 'link' and external_url is not null and markdown = '' and html is null and image_id is null)
    or (format = 'html' and external_url is null and description = '' and markdown = '' and html is not null and image_id is null)
    or (format = 'image' and external_url is null and description = '' and markdown = '' and html is null and image_id is not null)
  );

alter table project_documents
  add column share_code text unique,
  add column share_enabled boolean not null default false,
  add column share_expires_at timestamptz,
  add column share_password_hash text,
  add column share_password_encrypted text,
  add column share_version integer not null default 1 check (share_version > 0),
  add constraint project_document_share_code_check check (not share_enabled or share_code is not null);

create table project_document_share_attempts (
  document_id uuid not null references project_documents(id) on delete cascade,
  ip_address inet not null,
  failed_count integer not null default 0,
  window_started_at timestamptz not null default now(),
  primary key (document_id, ip_address)
);
