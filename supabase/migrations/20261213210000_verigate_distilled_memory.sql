create table if not exists public.verigate_distilled_memory (
  id bigint generated always as identity primary key,
  record_type text not null check (record_type in ('event', 'context')),
  attempt integer,
  avg_ms_per_char double precision,
  paste_count integer,
  confidence double precision,
  passed boolean,
  distilled_signal text check (
    distilled_signal is null or distilled_signal in (
      'paste_detected',
      'rapid_submission',
      'relevance_pass',
      'relevance_block'
    )
  ),
  summary text,
  created_at timestamptz not null default now()
);

alter table public.verigate_distilled_memory enable row level security;
