-- Stories (24 hours), direct messages and view-once photos

-- ---------- stories ----------
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  image_path text not null,
  caption text not null default '' check (char_length(caption) <= 120),
  created_at timestamptz not null default now()
);
create index on public.stories (created_at desc);
create index on public.stories (user_id);

create table public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
create index on public.story_views (user_id);

alter table public.stories enable row level security;
alter table public.story_views enable row level security;

-- authors keep access to their expired stories so the app can clean them up
create policy "members read live stories" on public.stories for select to authenticated
  using (user_id = (select auth.uid()) or (public.is_member() and created_at > now() - interval '24 hours'));
create policy "members add stories in season" on public.stories for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member() and (public.in_season() or public.is_owner())
    and split_part(image_path, '/', 1) = (select auth.uid())::text);
create policy "delete own stories" on public.stories for delete to authenticated using (user_id = (select auth.uid()));

-- only you and the story's author can see that you watched it
create policy "read own views or views of own stories" on public.story_views for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid())));
create policy "mark story seen" on public.story_views for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.stories s where s.id = story_id));

-- people can't backdate or postdate a story: the server sets the time
revoke insert, update on public.stories from anon, authenticated;
grant insert (image_path, caption) on public.stories to authenticated;
revoke insert, update on public.story_views from anon, authenticated;
grant insert (story_id) on public.story_views to authenticated;

-- ---------- direct messages ----------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'photo', 'story_reply')),
  body text not null default '' check (char_length(body) <= 1000),
  image_path text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  opened_at timestamptz,
  check (sender_id <> recipient_id),
  check ((kind = 'photo') = (image_path is not null)),
  check (kind = 'photo' or char_length(body) > 0)
);
create index on public.messages (sender_id, created_at desc);
create index on public.messages (recipient_id, created_at desc);
alter table public.messages enable row level security;

create policy "read own conversations" on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
create policy "members send messages" on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_member()
    and (image_path is null or image_path like (select auth.uid())::text || '/' || recipient_id::text || '/%'));
create policy "recipient marks read" on public.messages for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy "sender unsends" on public.messages for delete to authenticated using (sender_id = (select auth.uid()));

revoke insert, update on public.messages from anon, authenticated;
grant insert (recipient_id, kind, body, image_path) on public.messages to authenticated;
grant update (read_at, opened_at) on public.messages to authenticated;

-- a message can be marked read or opened once, and never un-marked
create or replace function public.before_message_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.read_at := coalesce(old.read_at, case when new.read_at is not null or new.opened_at is not null then now() end);
  new.opened_at := coalesce(old.opened_at, case when new.opened_at is not null then now() end);
  return new;
end $$;
create trigger messages_before_update before update on public.messages
for each row execute function public.before_message_update();
revoke execute on function public.before_message_update() from public, anon, authenticated;

-- ---------- private photo storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stories', 'stories', false, 5242880, array['image/jpeg']),
       ('direct', 'direct', false, 5242880, array['image/jpeg']);

create policy "view live story photos" on storage.objects for select to authenticated
  using (bucket_id = 'stories' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.stories s where s.image_path = name)));
create policy "upload own story photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own story photos" on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- direct photos live in <sender>/<recipient>/; the recipient can load one until it is opened
create policy "view direct photos once" on storage.objects for select to authenticated
  using (bucket_id = 'direct' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.messages m where m.image_path = name and m.recipient_id = (select auth.uid()) and m.opened_at is null)));
create policy "send direct photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'direct' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own direct photos" on storage.objects for delete to authenticated
  using (bucket_id = 'direct' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- live updates
alter publication supabase_realtime add table public.stories, public.messages;
