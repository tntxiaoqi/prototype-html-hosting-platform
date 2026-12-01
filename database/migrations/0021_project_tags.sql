alter table projects
  add column tags text[] not null default '{}',
  add constraint projects_tags_limit check (cardinality(tags) <= 20);
