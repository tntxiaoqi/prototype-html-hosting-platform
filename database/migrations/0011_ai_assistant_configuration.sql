alter table deepseek_configuration rename to ai_assistant_configuration;
alter table ai_assistant_configuration rename column encrypted_api_key to deepseek_encrypted_api_key;

alter table ai_assistant_configuration
  alter column deepseek_encrypted_api_key drop not null,
  add column codex_encrypted_api_key text,
  add column active_provider text not null default 'deepseek'
    check (active_provider in ('deepseek', 'codex'));

insert into ai_assistant_configuration (singleton) values (true) on conflict do nothing;
