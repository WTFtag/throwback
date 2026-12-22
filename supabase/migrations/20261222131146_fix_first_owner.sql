-- The first member could never become the owner: this trigger also reverted the
-- owner that after_join() sets. Only protect the owner once there is one.
create or replace function public.before_circle_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.owner is not null then
    new.owner := old.owner;
  end if;
  if new.max_members < (select count(*) from public.profiles) then
    raise exception 'limit_below_members' using errcode = 'P0001';
  end if;
  return new;
end $$;
