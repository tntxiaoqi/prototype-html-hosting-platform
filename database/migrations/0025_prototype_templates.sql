create table prototype_templates (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  source_kind text not null check (source_kind in ('html', 'zip', 'rar', 'folder')),
  source_name text not null,
  entry_path text not null,
  file_size bigint not null check (file_size > 0),
  uploaded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index prototype_templates_latest_idx on prototype_templates (created_at desc, id desc);
