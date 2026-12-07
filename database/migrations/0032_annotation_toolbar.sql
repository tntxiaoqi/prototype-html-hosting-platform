alter table project_annotations
  add column mode text not null default 'text' check (mode in ('text', 'image')),
  add column deleted_at timestamptz;

update project_annotations set mode = 'image' where image_type is not null or title <> '';
