-- Run once in Supabase SQL Editor. Storage is private. Never distribute service_role keys.
create extension if not exists pgcrypto;
create table if not exists public.photos (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 storage_path text not null unique,
 filename text not null,
 captured_at timestamptz,
 created_at timestamptz not null default now(),
 favorite boolean not null default false,
 constraint path_scoped_to_owner check (split_part(storage_path,'/',1)=owner_id::text)
);
create table if not exists public.albums (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(length(name) between 1 and 100),
 created_at timestamptz not null default now()
);
create table if not exists public.album_photos (
 album_id uuid not null references public.albums(id) on delete cascade,
 photo_id uuid not null references public.photos(id) on delete cascade,
 primary key(album_id,photo_id)
);
create index if not exists photos_owner_date_idx on public.photos(owner_id,captured_at desc);
create index if not exists albums_owner_idx on public.albums(owner_id);
alter table public.photos enable row level security;
alter table public.albums enable row level security;
alter table public.album_photos enable row level security;
create policy "read own photos" on public.photos for select to authenticated using (owner_id = (select auth.uid()));
create policy "insert own photos" on public.photos for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "update own photos" on public.photos for update to authenticated using (owner_id = (select auth.uid())) with check(owner_id=(select auth.uid()));
create policy "delete own photos" on public.photos for delete to authenticated using (owner_id=(select auth.uid()));
create policy "read own albums" on public.albums for select to authenticated using(owner_id=(select auth.uid()));
create policy "insert own albums" on public.albums for insert to authenticated with check(owner_id=(select auth.uid()));
create policy "update own albums" on public.albums for update to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create policy "delete own albums" on public.albums for delete to authenticated using(owner_id=(select auth.uid()));
create policy "read own album photos" on public.album_photos for select to authenticated using(
 exists(select 1 from public.albums a where a.id=album_id and a.owner_id=(select auth.uid()))
);
create policy "insert own album photos" on public.album_photos for insert to authenticated with check(
 exists(select 1 from public.albums a where a.id=album_id and a.owner_id=(select auth.uid()))
 and exists(select 1 from public.photos p where p.id=photo_id and p.owner_id=(select auth.uid()))
);
create policy "delete own album photos" on public.album_photos for delete to authenticated using(
 exists(select 1 from public.albums a where a.id=album_id and a.owner_id=(select auth.uid()))
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('photos','photos',false,52428800,array['image/png','image/jpeg','image/webp'])
 on conflict(id) do update set public=false,file_size_limit=52428800,allowed_mime_types=excluded.allowed_mime_types;
create policy "owner reads own image" on storage.objects for select to authenticated using(bucket_id='photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "owner uploads own image" on storage.objects for insert to authenticated with check(bucket_id='photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "owner deletes own image" on storage.objects for delete to authenticated using(bucket_id='photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
