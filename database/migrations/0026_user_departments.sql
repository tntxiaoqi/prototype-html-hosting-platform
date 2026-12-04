create table user_departments (
  user_id uuid not null references users(id) on delete cascade,
  department_id uuid not null references departments(id) on delete restrict,
  primary key (user_id, department_id)
);

create index user_departments_department_id_idx on user_departments (department_id, user_id);

insert into user_departments (user_id, department_id)
select id, department_id from users;

create function sync_primary_user_department() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if old.department_id = new.department_id then
      return new;
    end if;
    delete from user_departments where user_id = new.id and department_id = old.department_id;
  end if;

  insert into user_departments (user_id, department_id) values (new.id, new.department_id)
  on conflict do nothing;
  return new;
end;
$$;

create trigger users_sync_primary_department
after insert or update of department_id on users
for each row execute function sync_primary_user_department();
