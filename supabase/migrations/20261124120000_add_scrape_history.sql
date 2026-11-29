-- Scrape history: every run, every evaluated article and the resulting
-- state of each sector. Redis stays as the read cache for the home page;
-- these tables are the durable record.

create table public.sources (
  domain text primary key check (domain = lower(domain) and length(domain) between 1 and 253),
  tier text not null default 'unknown'
    check (tier in ('primary', 'national', 'regional', 'small', 'unknown')),
  weight numeric(4, 3) not null default 0.2 check (weight between 0 and 1),
  created_at timestamptz not null default now()
);

create table public.scrape_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('ok', 'partial', 'failed')),
  check ((finished_at is null) = (outcome is null)),
  check (finished_at is null or finished_at >= started_at)
);

create table public.articles (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.scrape_runs (id) on delete cascade,
  sector_id text not null check (sector_id in ('colectivo', 'tren', 'subte', 'aeronautic', 'education', 'health', 'public-admin', 'banking', 'logistics', 'justice')),
  position smallint not null check (position >= 0),
  url text not null check (length(url) between 1 and 2048),
  -- Null when the RSS item has no <source url>.
  domain text references public.sources (domain),
  headline text not null check (length(headline) between 1 and 1000),
  published_at timestamptz,
  verdict text not null
    check (verdict in ('active', 'possible', 'announced', 'past', 'lifted', 'not-affected', 'irrelevant')),
  reason text not null check (length(reason) between 1 and 1000),
  unique (run_id, sector_id, position),
  unique (run_id, sector_id, url)
);

create index articles_domain_idx on public.articles (domain);

create table public.sector_snapshots (
  run_id uuid not null references public.scrape_runs (id) on delete cascade,
  sector_id text not null check (sector_id in ('colectivo', 'tren', 'subte', 'aeronautic', 'education', 'health', 'public-admin', 'banking', 'logistics', 'justice')),
  -- Calendar date in America/Argentina/Buenos_Aires.
  operational_date date not null,
  status text not null check (status in ('normal', 'possible', 'announced', 'active', 'lifted')),
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  lead_article_id uuid references public.articles (id) on delete set null,
  source_domains text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (run_id, sector_id),
  check ((status = 'normal') = (lead_article_id is null))
);

create index sector_snapshots_history_idx on public.sector_snapshots (sector_id, operational_date desc, created_at desc);

-- Records one sector of one run atomically: registers unknown sources,
-- inserts the articles in evaluation order and writes the snapshot.
-- p_articles: [{ url, domain, headline, published_at, verdict, reason }]
-- p_lead_position: index in p_articles of the article behind the status, or null.
create function public.record_sector_snapshot(
  p_run_id uuid,
  p_sector_id text,
  p_operational_date date,
  p_status text,
  p_confidence numeric,
  p_lead_position integer,
  p_source_domains text[],
  p_articles jsonb
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lead_article_id uuid;
begin
  if jsonb_typeof(p_articles) is distinct from 'array' then
    raise exception 'p_articles must be a JSON array';
  end if;

  insert into public.sources (domain)
  select distinct item ->> 'domain'
  from jsonb_array_elements(p_articles) as item
  where item ->> 'domain' is not null
  on conflict (domain) do nothing;

  insert into public.articles (run_id, sector_id, position, url, domain, headline, published_at, verdict, reason)
  select
    p_run_id,
    p_sector_id,
    (ordinality - 1)::smallint,
    item ->> 'url',
    item ->> 'domain',
    item ->> 'headline',
    (item ->> 'published_at')::timestamptz,
    item ->> 'verdict',
    item ->> 'reason'
  from jsonb_array_elements(p_articles) with ordinality as entries (item, ordinality);

  if p_lead_position is not null then
    select id into strict v_lead_article_id
    from public.articles
    where run_id = p_run_id and sector_id = p_sector_id and position = p_lead_position;
  end if;

  insert into public.sector_snapshots (run_id, sector_id, operational_date, status, confidence, lead_article_id, source_domains)
  values (p_run_id, p_sector_id, p_operational_date, p_status, p_confidence, v_lead_article_id, coalesce(p_source_domains, '{}'));
end;
$$;

alter table public.sources enable row level security;
alter table public.scrape_runs enable row level security;
alter table public.articles enable row level security;
alter table public.sector_snapshots enable row level security;

-- Only the scraper (service role) reads and writes history for now.
-- Public reads will be granted explicitly when the UI needs them.
revoke all on public.sources, public.scrape_runs, public.articles, public.sector_snapshots from public, anon, authenticated;
grant select, insert, update on public.scrape_runs to service_role;
grant select, insert on public.sources, public.articles, public.sector_snapshots to service_role;

revoke all on function public.record_sector_snapshot(uuid, text, date, text, numeric, integer, text[], jsonb) from public, anon, authenticated;
grant execute on function public.record_sector_snapshot(uuid, text, date, text, numeric, integer, text[], jsonb) to service_role;
