-- History grows by every article of every run and would fill the free plan's
-- 500 MB in months. Runs older than 90 days are deleted every night; their
-- articles and snapshots go with them (on delete cascade).

create extension if not exists pg_cron;

-- Deleting an article makes Postgres look for snapshots that still point to it.
create index sector_snapshots_lead_article_idx on public.sector_snapshots (lead_article_id);

-- 7:15 UTC is 4:15 in Buenos Aires, between two scraper runs.
select cron.schedule(
  'prune-scrape-history',
  '15 7 * * *',
  $$delete from public.scrape_runs where started_at < now() - interval '90 days'$$
);
