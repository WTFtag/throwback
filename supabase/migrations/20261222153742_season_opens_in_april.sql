-- the season now opens on April 1 (was March 1); it still ends on August 31
create or replace function public.in_season() returns boolean
language sql stable set search_path = '' as $$
  select extract(month from now()) between 4 and 8;
$$;
