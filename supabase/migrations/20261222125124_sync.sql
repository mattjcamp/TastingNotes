-- Tasting Notes: a private copy of each person's notes.
--
-- The app keeps its notes in a SQLite database on the device
-- (src/lib/db/schema.ts). These tables mirror it, row for row, with an owner
-- added. Photos themselves are files in the `photos` storage bucket.
--
-- There are deliberately no foreign keys between these tables. Devices send
-- their rows in batches that may arrive in any order, and one rejected row
-- would hold up everything behind it.

-- Counts every change, so a device can ask for what's new since it last looked.
create sequence public.change_seq;

-- Decides what happens when a device sends a row.
create function public.stamp_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One writer at a time for each person. Without this, a change could become
  -- visible after one with a higher number, and a device would skip past it.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 0));

  -- A clock that runs fast mustn't win every future conflict.
  new.updated_at := least(
    new.updated_at,
    (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint + 60000);

  -- The latest edit wins, so an older one arriving late changes nothing.
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;

  new.seq := pg_catalog.nextval('public.change_seq');
  return new;
end;
$$;
revoke execute on function public.stamp_change() from public, anon, authenticated;

create table public.notebooks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  icon text not null,
  sort_order double precision not null,
  title_field_id text,
  photo_field_id text,
  detail1_field_id text,
  detail2_field_id text,
  detail3_field_id text,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index notebooks_changes on public.notebooks (user_id, seq);

create table public.sections (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  notebook_id text not null,
  name text not null,
  sort_order double precision not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index sections_changes on public.sections (user_id, seq);

create table public.fields (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  section_id text not null,
  type text not null,
  title text not null,
  sort_order double precision not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index fields_changes on public.fields (user_id, seq);

create table public.options (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  field_id text not null,
  label text not null,
  sort_order double precision not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index options_changes on public.options (user_id, seq);

create table public.notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  notebook_id text not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index notes_changes on public.notes (user_id, seq);

create table public.note_values (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  note_id text not null,
  field_id text not null,
  text_value text,
  number_value double precision,
  created_at bigint not null,
  updated_at bigint not null,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index note_values_changes on public.note_values (user_id, seq);

create table public.note_value_options (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  note_value_id text not null,
  option_id text not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index note_value_options_changes on public.note_value_options (user_id, seq);

create table public.photos (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  note_id text not null,
  field_id text not null,
  mime text not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  seq bigint not null default 0,
  primary key (user_id, id)
);
create index photos_changes on public.photos (user_id, seq);

-- Everyone can reach their own rows and nobody else's.
do $$
declare t text;
begin
  foreach t in array array['notebooks', 'sections', 'fields', 'options', 'notes', 'note_values', 'note_value_options', 'photos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid()))
         with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format(
      'create trigger stamp_change before insert or update on public.%I
         for each row execute function public.stamp_change()', t);
  end loop;
end;
$$;
revoke all on sequence public.change_seq from anon, authenticated;

-- The caller's changes after a given number, oldest first, from every table at
-- once so that none can be missed between tables.
create function public.pull_changes(after bigint, max_rows int)
returns table (seq bigint, table_name text, row_data jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  (select r.seq, 'notebooks', to_jsonb(r) - 'user_id' - 'seq'
   from public.notebooks r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'sections', to_jsonb(r) - 'user_id' - 'seq'
   from public.sections r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'fields', to_jsonb(r) - 'user_id' - 'seq'
   from public.fields r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'options', to_jsonb(r) - 'user_id' - 'seq'
   from public.options r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'notes', to_jsonb(r) - 'user_id' - 'seq'
   from public.notes r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'note_values', to_jsonb(r) - 'user_id' - 'seq'
   from public.note_values r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'note_value_options', to_jsonb(r) - 'user_id' - 'seq'
   from public.note_value_options r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  union all
  (select r.seq, 'photos', to_jsonb(r) - 'user_id' - 'seq'
   from public.photos r
   where r.user_id = (select auth.uid()) and r.seq > after
   order by r.seq limit least(max_rows, 1000))
  order by 1 limit least(max_rows, 1000);
$$;
revoke execute on function public.pull_changes(bigint, int) from public, anon;
grant execute on function public.pull_changes(bigint, int) to authenticated;

-- Photos: a private bucket where each person has a folder named by their id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 52428800, array['image/jpeg', 'image/png']);

create policy "own photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own photos: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own photos: replace" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own photos: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
