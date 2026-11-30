-- Autók SIM-kártyái (2026-11-30): telefonszám, kártyaszám (ICCID) és a kódok (PIN, PIN2, PUK, PUK2).
-- CSAK az admin látja és szerkeszti. A menedzser kártyánként csak azokat a kódokat látja, amiket az admin bejelölt
-- (manager_fields); amelyik kártyánál semmi nincs bejelölve, azt a menedzser egyáltalán nem látja.
-- Új tábla és függvény, a meglévő működésen nem változtat.

create table if not exists public.car_sims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  car_id uuid references public.cars(id) on delete set null,
  label text,          -- megjelölés, pl. a matrica színe („kékeszöld”)
  phone text,
  iccid text,          -- a SIM-kártya száma
  pin text,
  pin2 text,
  puk text,
  puk2 text,
  -- mely kódokat láthatja a menedzser ennél a kártyánál
  manager_fields text[] not null default '{}' check (manager_fields <@ array['pin', 'pin2', 'puk', 'puk2']::text[]),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists car_sims_ws on public.car_sims (workspace_id);

-- A táblát közvetlenül CSAK az admin éri el (olvasás és írás is)
alter table public.car_sims enable row level security;
drop policy if exists car_sims_admin on public.car_sims;
create policy car_sims_admin on public.car_sims for all
  using ((select public.is_admin()) and public.can_access_workspace(workspace_id))
  with check ((select public.is_admin()) and public.can_access_workspace(workspace_id));
revoke all on public.car_sims from anon;
grant select, insert, update, delete on public.car_sims to authenticated;

-- ki és mikor módosította utoljára (a kódok értéke szándékosan NEM kerül a naplóba)
create or replace function public.car_sims_touch()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists car_sims_touch on public.car_sims;
create trigger car_sims_touch before insert or update on public.car_sims
  for each row execute function public.car_sims_touch();
revoke all on function public.car_sims_touch() from public, anon, authenticated;

-- A menedzser nézete: csak azok a kártyák, ahol az admin legalább egy kódot megosztott, és csak a megosztott kódok.
-- (Az admin is hívhatja — ő ezen át is ugyanazt látja, amit a menedzser látna.)
create or replace function public.car_sims_for_manager(p_workspace uuid)
returns table (id uuid, car_id uuid, label text, phone text, iccid text, pin text, pin2 text, puk text, puk2 text, manager_fields text[])
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not (public.is_manager_or_admin() and public.can_access_workspace(p_workspace)) then
    raise exception 'Nincs jogosultság' using errcode = '42501';
  end if;
  return query
    select s.id, s.car_id, s.label, s.phone, s.iccid,
           case when 'pin'  = any(s.manager_fields) then s.pin  end,
           case when 'pin2' = any(s.manager_fields) then s.pin2 end,
           case when 'puk'  = any(s.manager_fields) then s.puk  end,
           case when 'puk2' = any(s.manager_fields) then s.puk2 end,
           s.manager_fields
      from public.car_sims s
     where s.workspace_id = p_workspace and cardinality(s.manager_fields) > 0
     order by s.created_at;
end $$;
revoke all on function public.car_sims_for_manager(uuid) from public, anon;
grant execute on function public.car_sims_for_manager(uuid) to authenticated;
