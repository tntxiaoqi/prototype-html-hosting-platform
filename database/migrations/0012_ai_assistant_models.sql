alter table ai_assistant_configuration
  add column deepseek_model text not null default 'deepseek-flash',
  add column codex_model text not null default 'gpt-6-sol';
