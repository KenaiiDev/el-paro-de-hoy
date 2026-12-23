-- A general strike is recorded next to the sectors, under its own id. The app
-- keeps it apart from the sectors; the history only needs to accept the id.

alter table public.articles
  drop constraint articles_sector_id_check,
  add constraint articles_sector_id_check
    check (sector_id in ('general', 'colectivo', 'tren', 'subte', 'aeronautic', 'education', 'health', 'public-admin', 'banking', 'logistics', 'justice'));

alter table public.sector_snapshots
  drop constraint sector_snapshots_sector_id_check,
  add constraint sector_snapshots_sector_id_check
    check (sector_id in ('general', 'colectivo', 'tren', 'subte', 'aeronautic', 'education', 'health', 'public-admin', 'banking', 'logistics', 'justice'));
