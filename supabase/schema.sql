-- Skema Supabase untuk Dashboard Kelas AJAR ICCN
-- Satu tabel dokumen (kegiatan, usulan, privat) + daftar PIC berbasis user id.

create table if not exists public.docs (
  coll text not null check (coll in ('kegiatan','usulan','privat')),
  id text not null check (char_length(id) between 1 and 64),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 500000),
  owner uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (coll, id)
);

create table if not exists public.pic (
  user_id uuid primary key references auth.users(id) on delete cascade,
  catatan text,
  created_at timestamptz not null default now()
);

alter table public.docs enable row level security;
alter table public.pic enable row level security;  -- tanpa policy: tidak bisa dibaca/diubah dari klien

create or replace function public.is_pic() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.pic where user_id = (select auth.uid())) $$;

revoke all on function public.is_pic() from public;
grant execute on function public.is_pic() to anon, authenticated;

create or replace function public.docs_touch() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); new.owner := old.owner; return new; end $$;

drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before update on public.docs
for each row execute function public.docs_touch();

-- Baca: kegiatan & usulan terbuka untuk semua (termasuk tamu); privat hanya pemilik atau PIC
create policy docs_select on public.docs for select to anon, authenticated
using (coll in ('kegiatan','usulan') or (coll = 'privat' and (id = (select auth.uid())::text or (select public.is_pic()))));

-- Tulis: kegiatan hanya PIC; usulan/privat hanya dokumen milik sendiri (id = user id)
create policy docs_insert on public.docs for insert to authenticated
with check ((coll = 'kegiatan' and (select public.is_pic())) or (coll in ('usulan','privat') and id = (select auth.uid())::text));

create policy docs_update on public.docs for update to authenticated
using ((coll = 'kegiatan' and (select public.is_pic())) or (coll in ('usulan','privat') and id = (select auth.uid())::text))
with check ((coll = 'kegiatan' and (select public.is_pic())) or (coll in ('usulan','privat') and id = (select auth.uid())::text));

create policy docs_delete on public.docs for delete to authenticated
using ((coll = 'kegiatan' and (select public.is_pic())) or (coll in ('usulan','privat') and id = (select auth.uid())::text));

grant select on public.docs to anon;
grant select, insert, update, delete on public.docs to authenticated;

alter publication supabase_realtime add table public.docs;
