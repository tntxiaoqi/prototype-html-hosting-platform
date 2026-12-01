create table project_collaboration_departments (
  project_id uuid not null references projects(id) on delete cascade,
  department_id uuid not null references departments(id) on delete restrict,
  primary key (project_id, department_id)
);

create index project_collaboration_departments_by_department
  on project_collaboration_departments (department_id, project_id);
