-- Frostdragon Tyrant: optional third alliance group and editable group TAG labels.
-- Run once in the Supabase SQL Editor. Existing Alliance A/B assignments are unchanged.
alter table public.footer_settings
  add column if not exists frostdragon_alliance_config jsonb not null
  default '{"enabled":{"A":true,"B":true,"C":false},"tags":{"A":"","B":"","C":""}}'::jsonb;

comment on column public.footer_settings.frostdragon_alliance_config is
  'Frostdragon alliance group visibility and manual TAG labels; Alliance A/B enabled by default, Alliance C optional.';
