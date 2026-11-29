-- Box-lap: fotó az eltérés-számlálók mellé (2026-11-29)
-- A futár a megálló egy eltérés-fajtájához (túlméretes, érvénytelen kód, NF, hiány…) képet csatolhat:
-- pl. egy fotó több csomagról, amik mind túlméretesek voltak. Nem csomagonkénti tétel (az a box_stop_items),
-- csak kép a számláló mellé. Új tábla, a meglévő működésen nem változtat.

create table if not exists public.box_stop_field_photos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  stop_id uuid not null references public.box_sheet_stops(id) on delete cascade,
  field text not null check (field in ('missorted', 'nf', 'oversize', 'shortage', 'returned', 'invalid_code', 'do_not_place', 'cancelled', 'left_on_car')),
  storage_path text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists box_stop_field_photos_stop on public.box_stop_field_photos (stop_id);

-- RLS: mint a csomag-eltéréseknél — a lap tulajdonosa és a vezetők írják / látják
alter table public.box_stop_field_photos enable row level security;
drop policy if exists bsfp_all on public.box_stop_field_photos;
create policy bsfp_all on public.box_stop_field_photos for all
  using (public.can_access_workspace(workspace_id) and exists (
    select 1 from public.box_sheet_stops st join public.box_sheets sh on sh.id = st.sheet_id
     where st.id = box_stop_field_photos.stop_id and (sh.user_id = (select auth.uid()) or (select public.is_manager_or_admin()))))
  with check (public.can_access_workspace(workspace_id) and exists (
    select 1 from public.box_sheet_stops st join public.box_sheets sh on sh.id = st.sheet_id
     where st.id = box_stop_field_photos.stop_id and (sh.user_id = (select auth.uid()) or (select public.is_manager_or_admin()))));

revoke all on public.box_stop_field_photos from anon;
grant select, insert, update, delete on public.box_stop_field_photos to authenticated;
