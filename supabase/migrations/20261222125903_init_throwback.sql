-- people in the circle (a row here = a member)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._]{2,24}$'),
  created_at timestamptz not null default now()
);

-- one row: circle settings
create table public.circle (
  id int primary key default 1 check (id = 1),
  max_members int not null default 30 check (max_members in (30,40,50)),
  owner uuid references public.profiles(id)
);
insert into public.circle (id) values (1);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  image_path text not null,
  caption text not null default '' check (char_length(caption) <= 500),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index on public.posts (created_at desc);

create table public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index on public.comments (post_id, created_at);

create table public.playlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  title text not null check (char_length(title) between 1 and 120),
  artist text not null default '' check (char_length(artist) <= 120),
  created_at timestamptz not null default now()
);

-- helpers
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.circle where owner = auth.uid());
$$;
create or replace function public.in_season() returns boolean
language sql stable set search_path = '' as $$
  select extract(month from now()) between 3 and 8;
$$;

-- joining: enforce the member limit; first member becomes the owner
create or replace function public.before_join() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lim int; n int;
begin
  perform 1 from public.circle where id = 1 for update;
  select max_members into lim from public.circle where id = 1;
  select count(*) into n from public.profiles;
  if n >= lim then
    raise exception 'circle_full' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger profiles_before_join before insert on public.profiles
for each row execute function public.before_join();

create or replace function public.after_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.circle set owner = new.id where id = 1 and owner is null;
  return new;
end $$;
create trigger profiles_after_join after insert on public.profiles
for each row execute function public.after_join();

-- editing a post only touches caption; stamp edited_at
create or replace function public.before_post_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.id := old.id; new.user_id := old.user_id; new.image_path := old.image_path; new.created_at := old.created_at;
  new.edited_at := now();
  return new;
end $$;
create trigger posts_before_update before update on public.posts
for each row execute function public.before_post_update();

-- the owner can't lower the limit below the current member count
create or replace function public.before_circle_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner := old.owner;
  if new.max_members < (select count(*) from public.profiles) then
    raise exception 'limit_below_members' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger circle_before_update before update on public.circle
for each row execute function public.before_circle_update();

-- row level security
alter table public.profiles enable row level security;
alter table public.circle enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.playlist enable row level security;

create policy "members read profiles" on public.profiles for select to authenticated using (public.is_member() or id = auth.uid());
create policy "join as yourself" on public.profiles for insert to authenticated with check (id = auth.uid());

create policy "signed in read circle" on public.circle for select to authenticated using (true);
create policy "owner sets limit" on public.circle for update to authenticated using (public.is_owner()) with check (public.is_owner());

create policy "members read posts" on public.posts for select to authenticated using (public.is_member());
create policy "members post in season" on public.posts for insert to authenticated
  with check (user_id = auth.uid() and public.is_member() and (public.in_season() or public.is_owner()));
create policy "edit own posts" on public.posts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own posts" on public.posts for delete to authenticated using (user_id = auth.uid());

create policy "members read likes" on public.likes for select to authenticated using (public.is_member());
create policy "members like" on public.likes for insert to authenticated with check (user_id = auth.uid() and public.is_member());
create policy "unlike own" on public.likes for delete to authenticated using (user_id = auth.uid());

create policy "members read comments" on public.comments for select to authenticated using (public.is_member());
create policy "members comment" on public.comments for insert to authenticated with check (user_id = auth.uid() and public.is_member());
create policy "delete own comments" on public.comments for delete to authenticated using (user_id = auth.uid());

create policy "members read playlist" on public.playlist for select to authenticated using (public.is_member());
create policy "members add songs" on public.playlist for insert to authenticated with check (user_id = auth.uid() and public.is_member());
create policy "remove own songs" on public.playlist for delete to authenticated using (user_id = auth.uid());

revoke execute on function public.before_join() from public, anon, authenticated;
revoke execute on function public.after_join() from public, anon, authenticated;
revoke execute on function public.before_circle_update() from public, anon, authenticated;

-- photo storage: private bucket, members read, upload into your own folder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg']);

create policy "members view photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member());
create policy "members upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- live updates
alter publication supabase_realtime add table public.posts, public.likes, public.comments, public.playlist;
