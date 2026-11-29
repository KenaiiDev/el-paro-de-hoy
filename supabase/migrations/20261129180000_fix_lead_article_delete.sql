-- "on delete set null" contradicted the check that requires a lead article for
-- every non-normal snapshot. Deleting a lead article on its own is now rejected
-- by the foreign key; deleting a whole run still cascades to both tables.

alter table public.sector_snapshots
  drop constraint sector_snapshots_lead_article_id_fkey,
  add constraint sector_snapshots_lead_article_id_fkey
    foreign key (lead_article_id) references public.articles (id) on delete no action;
