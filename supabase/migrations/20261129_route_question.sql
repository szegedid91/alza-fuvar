-- „Melyik járatot viszed?” — ha a futár megérkezett (be van csekkolva), de a mostani körére nincs járat a beosztásban,
-- az app megkérdezi, és a választ beírja a beosztásba. A vezetők (admin + menedzser) értesítést kapnak, hogy nem volt
-- járatra osztva, és az Áttekintésben is nyoma marad.
--
-- A futár a beosztást közvetlenül nem írhatja és a többiekét nem látja, ezért a kérdést és a választ a szerver intézi.
-- Csak Box-napon kérdez (az XL-nek nincs járata).

create table if not exists public.route_claims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  work_date date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  round integer not null,
  car_id uuid references public.cars(id) on delete set null,
  route_id uuid references public.route_names(id) on delete set null, -- null = „egyik sem ezek közül”
  created_at timestamptz not null default now(),
  unique (user_id, work_date, round)
);
create index if not exists route_claims_ws_date_idx on public.route_claims (workspace_id, work_date);
create index if not exists route_claims_car_idx on public.route_claims (car_id);
create index if not exists route_claims_route_idx on public.route_claims (route_id);

alter table public.route_claims enable row level security;
drop policy if exists rc_select on public.route_claims;
create policy rc_select on public.route_claims for select
  using (public.can_access_workspace(workspace_id) and ((select public.is_manager_or_admin()) or user_id = (select auth.uid())));
-- írni csak a lenti függvény tud (SECURITY DEFINER) — közvetlen INSERT/UPDATE/DELETE szabály szándékosan nincs

-- Melyik körről van szó, és kell-e kérdezni. Belső segéd: csak a lenti két függvény hívja.
create or replace function public.route_claim_target(
  out o_ws uuid, out o_car uuid, out o_day date, out o_round integer, out o_shift uuid, out o_ask boolean)
returns record
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid(); v_done integer := 0; v_can boolean := true; e record;
  v_ids uuid[]; v_s public.shifts; v_now timestamp := now() at time zone 'Europe/Budapest';
begin
  o_ask := false;
  select m.o_ws, m.o_car, m.o_day into o_ws, o_car, o_day from public.my_open_checkin() m;
  if o_car is null then return; end if;

  -- hány kört zárt már le ma: egy „Járat kész” csak akkor számít, ha előtte volt „Kiindultam” (ahogy a kliens is számolja)
  for e in select kind::text as kind from public.status_events where user_id = v_uid and work_date = o_day and kind::text in ('departed', 'done') order by at loop
    if e.kind = 'departed' then v_can := true;
    elsif v_can then v_done := v_done + 1; v_can := false;
    end if;
  end loop;

  select array_agg(s.id order by s.round) into v_ids from public.shifts s
   where s.workspace_id = o_ws and s.work_date = o_day and v_uid in (s.driver_id, s.loader_id, s.trainee_id);

  if coalesce(array_length(v_ids, 1), 0) > 0 then
    -- a soron következő beosztott köre; ha mindet lezárta, csak elszámolni jött vissza
    if v_done >= array_length(v_ids, 1) then return; end if;
    select * into v_s from public.shifts where id = v_ids[v_done + 1];
    o_shift := v_s.id; o_round := v_s.round;
    o_ask := v_s.route_id is null
      and coalesce(v_s.is_box, (select cc.box_sheet from public.cars c join public.car_categories cc on cc.id = c.category_id where c.id = v_s.car_id), false);
  else
    -- egyáltalán nincs beosztva: az esti / éjszakai érkezés az 1. kör, a reggeli a 2.
    if v_done > 0 then return; end if;
    o_round := case when v_now::date < o_day or extract(hour from v_now) < 3 then 1 else 2 end;
    -- ha az autónak erre a körre van beosztott párosa, őket kérdezzük (vagy a járat átvétele kártya segít)
    if exists (select 1 from public.shifts s where s.work_date = o_day and s.car_id = o_car and s.round = o_round) then return; end if;
    o_ask := coalesce((select cc.box_sheet from public.cars c join public.car_categories cc on cc.id = c.category_id where c.id = o_car), false);
  end if;

  -- erre a körre már válaszolt (akár azzal, hogy egyik sem)
  if o_ask and exists (select 1 from public.route_claims rc where rc.user_id = v_uid and rc.work_date = o_day and rc.round = o_round) then
    o_ask := false;
  end if;
end $$;

revoke all on function public.route_claim_target() from public, anon, authenticated;

-- A kérdés: kell-e kérdezni, és melyik járatok szabadok abban a körben
create or replace function public.route_question()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare t record; v_routes jsonb;
begin
  if auth.uid() is null or not public.is_active() then raise exception 'Nincs jogosultság'; end if;
  select * into t from public.route_claim_target();
  if not coalesce(t.o_ask, false) then return jsonb_build_object('ask', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object('route_id', r.id, 'code', r.code,
           'stops', (select count(*) from public.route_stops rs where rs.route_id = r.id)) order by r.sort_order, r.code), '[]'::jsonb)
    into v_routes
    from public.route_names r
   where r.workspace_id = t.o_ws and r.active and not r.is_relief
     and not exists (select 1 from public.shifts s where s.work_date = t.o_day and s.round = t.o_round and s.route_id = r.id);
  return jsonb_build_object('ask', true, 'round', t.o_round,
    'plate', (select plate from public.cars where id = t.o_car), 'routes', v_routes);
end $$;

revoke all on function public.route_question() from public, anon;
grant execute on function public.route_question() to authenticated;

-- A válasz: a járat bekerül a beosztásba (p_route_id null = „egyik sem ezek közül”), a vezetők értesítést kapnak
create or replace function public.claim_route(p_route_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid(); t record; v_code text; v_who text; v_plate text; v_secret text; v_users uuid[]; n integer;
begin
  if v_uid is null or not public.is_active() then raise exception 'Nincs jogosultság'; end if;
  select * into t from public.route_claim_target();
  if not coalesce(t.o_ask, false) then raise exception 'Erre a körre már megvan a járatod.'; end if;
  select plate into v_plate from public.cars where id = t.o_car;
  select coalesce(nullif(full_name, ''), email, 'Munkatárs') into v_who from public.profiles where id = v_uid;

  if p_route_id is not null then
    select code into v_code from public.route_names where id = p_route_id and workspace_id = t.o_ws and active;
    if v_code is null then raise exception 'Ismeretlen járat'; end if;
    if exists (select 1 from public.shifts s where s.work_date = t.o_day and s.round = t.o_round and s.route_id = p_route_id) then
      raise exception 'A(z) % járatot közben már más vitte el. Válassz másikat.', v_code;
    end if;
    if t.o_shift is not null then
      update public.shifts set route_id = p_route_id where id = t.o_shift and route_id is null;
      get diagnostics n = row_count;
      if n = 0 then raise exception 'A társad közben már választott járatot.'; end if;
    else
      insert into public.shifts (workspace_id, work_date, car_id, round, driver_id, route_id, created_by)
      values (t.o_ws, t.o_day, t.o_car, t.o_round, v_uid, p_route_id, v_uid);
    end if;
  end if;

  insert into public.route_claims (workspace_id, work_date, user_id, round, car_id, route_id)
  values (t.o_ws, t.o_day, v_uid, t.o_round, t.o_car, p_route_id);

  begin
    select value into v_secret from public.internal_config where key = 'edge_shared_secret';
    v_users := array_remove(public.workspace_leaders(t.o_ws), v_uid);
    if v_users is not null and array_length(v_users, 1) > 0 then
      perform net.http_post(
        url := 'https://jmhqsfeqfghzxsyqjgjd.supabase.co/functions/v1/send-push',
        body := jsonb_build_object('user_ids', to_jsonb(v_users),
          'title', '📋 Nem volt járatra osztva: ' || v_who,
          'body', case when v_code is not null
                       then 'A(z) ' || v_code || ' járatot választotta (' || coalesce(v_plate, '?') || ', ' || t.o_round || '. kör). A beosztásba bekerült.'
                       else 'Megérkezett (' || coalesce(v_plate, '?') || ', ' || t.o_round || '. kör), de a szabad járatok közül egyiket sem viszi. Nézz rá a beosztásra.' end,
          'url', '/beosztas-szerkeszto'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-alza-secret', coalesce(v_secret, '')));
    end if;
  exception when others then null; -- az értesítés hibája ne akassza meg a választást
  end;
  return jsonb_build_object('code', v_code, 'round', t.o_round);
end $$;

revoke all on function public.claim_route(uuid) from public, anon;
grant execute on function public.claim_route(uuid) to authenticated;

-- Tesztnap újraindítása: a saját járat-választások is törlődnek, és kérhető JÁRAT NÉLKÜLI beosztás
-- (p_no_route), hogy a „Melyik járatot viszed?” kérdés a gépen is kipróbálható legyen.
drop function if exists public.test_day_reset(boolean);
create or replace function public.test_day_reset(p_inspection boolean default false, p_no_route boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_date date := public.work_day_now();
  v_ws uuid := '2ba7e471-9850-46af-8cab-aa0b069eed06';
  v_pref_car uuid := '0735aebb-6eaf-44f8-8462-6e5d975998c4';
  v_car uuid; v_route uuid; v_created boolean := false;
  v_cars uuid[]; v_day date; v_days date[]; v_cleared date[] := '{}';
  n int; n_sheets int := 0; n_events int := 0; n_checkins int := 0; n_runs int := 0; n_insp int := 0;
begin
  if v_uid is null or not public.is_active() or v_uid not in ('300c3aee-9121-4f1f-b630-33179be8d775'::uuid, '0e932757-418f-49fe-a9a1-dfe97556026d'::uuid) then
    raise exception 'TEST_ONLY: a tesztnap újraindítása csak a tesztfutár fiókjával érhető el';
  end if;

  -- a mostani munkanap + a beragadt (nyitott becsekkolású) napok, a legrégebbitől
  select array_agg(d order by d) into v_days from (
    select v_date as d
    union
    select ci.work_date from check_ins ci where ci.user_id = v_uid and ci.checked_out_at is null and ci.work_date >= v_date - 30 and ci.work_date <= v_date
  ) x;

  foreach v_day in array v_days loop
    begin
      select coalesce(array_agg(distinct x.car_id), '{}') into v_cars from (
        select car_id from shifts where work_date = v_day and v_uid in (driver_id, loader_id, trainee_id)
        union select car_id from check_ins where work_date = v_day and user_id = v_uid
      ) x;

      delete from box_issue_reports where created_by = v_uid and (created_at at time zone 'Europe/Budapest')::date = v_day;
      delete from route_handovers where work_date = v_day and v_uid in (to_user, from_user);
      delete from route_claims where work_date = v_day and user_id = v_uid;
      delete from box_sheets where user_id = v_uid and work_date = v_day;
      get diagnostics n = row_count; n_sheets := n_sheets + n;
      delete from status_events where user_id = v_uid and work_date = v_day;
      get diagnostics n = row_count; n_events := n_events + n;
      delete from route_stop_logs where work_date = v_day and user_id = v_uid;
      -- a járat-haladást csak akkor nullázzuk, ha az autón aznap rajtam kívül senki nincs beosztva
      delete from route_runs rr where rr.work_date = v_day and rr.car_id = any(v_cars)
        and not exists (select 1 from shifts s where s.work_date = v_day and s.car_id = rr.car_id
                         and (coalesce(s.driver_id, v_uid) <> v_uid or coalesce(s.loader_id, v_uid) <> v_uid or coalesce(s.trainee_id, v_uid) <> v_uid));
      get diagnostics n = row_count; n_runs := n_runs + n;
      delete from cleanings where user_id = v_uid and work_date = v_day;
      if p_inspection then
        delete from car_inspections where user_id = v_uid and work_date = v_day;
        get diagnostics n = row_count; n_insp := n_insp + n;
      end if;
      delete from check_ins where user_id = v_uid and work_date = v_day;
      get diagnostics n = row_count; n_checkins := n_checkins + n;
      if v_day <> v_date then v_cleared := v_cleared || v_day; end if;
    exception when others then
      -- egy régi nap (pl. zárolt hónap) ne akassza meg a mai újraindítást; a mai nap hibája viszont igen
      if v_day = v_date then raise; end if;
    end;
  end loop;

  -- beosztás a mostani munkanapra, ha nincs: előbb a szokásos tesztautó, különben bármelyik szabad Box-autó
  if not exists (select 1 from shifts where work_date = v_date and v_uid in (driver_id, loader_id, trainee_id)) then
    select c.id into v_car from cars c
     where c.id = v_pref_car and c.active and not exists (select 1 from shifts x where x.work_date = v_date and x.car_id = c.id);
    if v_car is null then
      select c.id into v_car from cars c join car_categories cc on cc.id = c.category_id
       where c.workspace_id = v_ws and c.active and cc.box_sheet
         and not exists (select 1 from shifts x where x.work_date = v_date and x.car_id = c.id)
       order by c.plate limit 1;
    end if;
    if v_car is null then
      raise exception 'Ma nincs szabad autó a tesztnaphoz — a Beosztásban adj autót a tesztfutárnak';
    end if;
    if not p_no_route then
      select r.id into v_route from route_names r
       where r.workspace_id = v_ws and exists (select 1 from route_stops rs where rs.route_id = r.id)
         and not exists (select 1 from shifts x where x.work_date = v_date and x.route_id = r.id and x.round = 1)
       order by r.sort_order, r.code limit 1;
    end if;
    insert into shifts (workspace_id, work_date, car_id, driver_id, round, route_id, created_by)
    values (v_ws, v_date, v_car, v_uid, 1, v_route, v_uid);
    v_created := true;
  elsif p_no_route then
    -- a meglévő tesztbeosztásról lekerül a járat (csak ahol a tesztfutár egyedül van a beosztáson)
    update shifts s set route_id = null
     where s.work_date = v_date and s.route_id is not null and v_uid in (s.driver_id, s.loader_id, s.trainee_id)
       and coalesce(s.driver_id, v_uid) = v_uid and coalesce(s.loader_id, v_uid) = v_uid and coalesce(s.trainee_id, v_uid) = v_uid;
  end if;

  return jsonb_build_object('date', v_date, 'sheets', n_sheets, 'events', n_events, 'checkins', n_checkins, 'runs', n_runs,
    'inspections', n_insp, 'shift_created', v_created, 'cleared_days', to_jsonb(v_cleared),
    'shifts', (select coalesce(jsonb_agg(jsonb_build_object('round', s.round, 'route', r.code, 'plate', c.plate) order by s.round), '[]'::jsonb)
                 from shifts s join cars c on c.id = s.car_id left join route_names r on r.id = s.route_id
                where s.work_date = v_date and v_uid in (s.driver_id, s.loader_id, s.trainee_id)));
end $$;

revoke all on function public.test_day_reset(boolean, boolean) from public, anon;
grant execute on function public.test_day_reset(boolean, boolean) to authenticated;
