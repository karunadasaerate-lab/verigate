create table if not exists public.gate_telemetry (
  id bigint generated always as identity primary key,
  attempt integer not null check (attempt between 1 and 100),
  avg_ms_per_char double precision not null check (avg_ms_per_char >= 0),
  paste_count integer not null check (paste_count >= 0),
  confidence double precision not null check (confidence between 0 and 1),
  passed boolean not null,
  distilled_signal text not null check (
    distilled_signal in (
      'paste_detected',
      'rapid_submission',
      'relevance_pass',
      'relevance_block'
    )
  ),
  created_at timestamptz not null default now()
);

create index if not exists gate_telemetry_created_at_idx
  on public.gate_telemetry (created_at desc);

alter table public.gate_telemetry enable row level security;

create table if not exists public.site_keys (
  site_key text primary key,
  domain text not null,
  secret_hash text not null check (length(secret_hash) = 64),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists site_keys_domain_idx
  on public.site_keys (domain);

alter table public.site_keys enable row level security;
