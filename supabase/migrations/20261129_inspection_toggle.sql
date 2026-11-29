-- Körbefotózás ki-be kapcsolása munkaterületenként (csak admin állíthatja: a workspaces UPDATE szabálya admin-only).
-- Alapból BE van kapcsolva, tehát a migráció önmagában semmin nem változtat.
--
-- require_inspection        : kéri-e az app becsekkolás után az autó körbefotózását
-- inspection_required_from  : a legutóbbi BEkapcsolás ideje — aki ennél korábban csekkolt be (fotó nélkül, mert akkor
--                             nem kellett), azt a visszakapcsolás nem zárja ki menet közben a Box-lapról

alter table public.workspaces
  add column if not exists require_inspection boolean not null default true,
  add column if not exists inspection_required_from timestamptz;

create or replace function public.workspace_inspection_toggle()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.require_inspection is distinct from old.require_inspection then
    if new.require_inspection then
      new.inspection_required_from := now();
    else
      -- kikapcsoláskor a futó „hiányzik a körbefotózás” emlékeztetők lezárulnak
      update public.inspection_reminders set resolved_at = now()
       where workspace_id = new.id and resolved_at is null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists workspaces_inspection_toggle on public.workspaces;
create trigger workspaces_inspection_toggle
  before update of require_inspection on public.workspaces
  for each row execute function public.workspace_inspection_toggle();

-- A 20 méteres kör elhagyása utáni emlékeztető: kikapcsolt körbefotózásnál nem megy ki, a sor lezárul
create or replace function public.push_inspection_reminder(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_secret text; v_row public.inspection_reminders;
begin
  select * into v_row from public.inspection_reminders where id = p_id;
  if v_row.id is null or v_row.resolved_at is not null then return; end if;
  if exists (select 1 from public.car_inspections i where i.car_id = v_row.car_id and i.work_date = v_row.work_date and i.completed_at is not null)
     or exists (select 1 from public.workspaces w where w.id = v_row.workspace_id and not w.require_inspection) then
    update public.inspection_reminders set resolved_at = now() where id = p_id;
    return;
  end if;
  select value into v_secret from public.internal_config where key = 'edge_shared_secret';
  perform net.http_post(
    url := 'https://jmhqsfeqfghzxsyqjgjd.supabase.co/functions/v1/notify-inspection',
    body := jsonb_build_object('reminder_id', p_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alza-secret', coalesce(v_secret, '')));
  update public.inspection_reminders set last_notified_at = now(), notify_count = notify_count + 1 where id = p_id;
exception when others then return;
end $function$;

-- „Fotó nélkül csekkolt be” figyelmeztetések (futárnak 10 és 15 percnél, vezetőknek 15 percnél):
-- csak ott, ahol a körbefotózás be van kapcsolva, és csak a bekapcsolás utáni becsekkolásokra
create or replace function public.tick_photo_missing_alerts()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r record; v_secret text; v_mgr uuid[]; v_who text; v_mins int; v_url text;
begin
  select value into v_secret from public.internal_config where key = 'edge_shared_secret';
  v_url := 'https://jmhqsfeqfghzxsyqjgjd.supabase.co/functions/v1/send-push';
  for r in
    select c.id, c.workspace_id, c.user_id, c.car_id, c.checked_in_at, ca.plate,
           c.inspection_alert_sent_at, c.inspection_crew_reminders, c.inspection_crew_reminded_at
      from public.check_ins c
      join public.cars ca on ca.id = c.car_id
      join public.workspaces w on w.id = c.workspace_id
     where c.work_date >= (now() at time zone 'Europe/Budapest')::date
       and w.require_inspection
       and (w.inspection_required_from is null or c.checked_in_at >= w.inspection_required_from)
       and c.checked_out_at is null and c.inspection_waived_at is null
       and c.checked_in_at < now() - interval '10 minutes'
       and (c.inspection_alert_sent_at is null or c.inspection_crew_reminders < 2)
       and not exists (select 1 from public.car_inspections i where i.car_id = c.car_id and i.work_date = c.work_date and i.completed_at is not null)
  loop
    begin
      v_mins := greatest(1, floor(extract(epoch from (now() - r.checked_in_at)) / 60))::int;
      if r.inspection_crew_reminders < 2
         and (r.inspection_crew_reminders = 0 or r.inspection_crew_reminded_at < now() - interval '5 minutes')
         and not exists (select 1 from public.inspection_reminders ir where ir.car_id = r.car_id and ir.work_date >= (now() at time zone 'Europe/Budapest')::date and ir.resolved_at is null)
      then
        perform net.http_post(url := v_url,
          body := jsonb_build_object('user_ids', to_jsonb(array[r.user_id]),
            'title', case when r.inspection_crew_reminders = 0 then '📷 Fotózd körbe az autót: ' || coalesce(r.plate, '?') else '📷 Még mindig hiányzik a körbefotózás: ' || coalesce(r.plate, '?') end,
            'body', case when r.inspection_crew_reminders = 0
                         then v_mins || ' perce becsekkoltál, de az 5 ellenőrző fotó még nincs meg. Enélkül a nap nem mehet tovább (tankolás, Box-lap, nap lezárása zárva).'
                         else 'A vezetők is jelzést kapnak. Ha nem tudsz fotózni, kérj vezetői engedélyt az Autó-ellenőrzés oldalon.' end,
            'url', '/ellenorzes'),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-alza-secret', coalesce(v_secret, '')));
        update public.check_ins set inspection_crew_reminders = r.inspection_crew_reminders + 1, inspection_crew_reminded_at = now() where id = r.id;
      end if;
      if r.inspection_alert_sent_at is null and r.checked_in_at < now() - interval '15 minutes' then
        select coalesce(nullif(full_name, ''), email, 'Munkatárs') into v_who from public.profiles where id = r.user_id;
        v_mgr := public.workspace_leaders(r.workspace_id);
        if v_mgr is not null then
          perform net.http_post(url := v_url,
            body := jsonb_build_object('user_ids', to_jsonb(v_mgr), 'title', '📷 Fotó nélkül csekkolt be: ' || coalesce(r.plate, '?'),
              'body', coalesce(v_who, '?') || ' ' || v_mins || ' perce becsekkolt, de az autó még nincs körbefotózva. Rákérdezés vagy továbbengedés az Áttekintésben.',
              'url', '/attekintes'),
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-alza-secret', coalesce(v_secret, '')));
        end if;
        update public.check_ins set inspection_alert_sent_at = now() where id = r.id;
      end if;
    exception when others then null;
    end;
  end loop;
end $function$;

revoke all on function public.workspace_inspection_toggle() from public, anon, authenticated;

-- A kapcsoló átállítása a naplóba kerül (a munkaterület-napló eddig csak a felsorolt mezők változására írt sort)
drop trigger if exists audit_workspaces on public.workspaces;
create trigger audit_workspaces
  after update on public.workspaces
  for each row
  when (old.driver_day_rate is distinct from new.driver_day_rate
     or old.loader_day_rate is distinct from new.loader_day_rate
     or old.geo_lat is distinct from new.geo_lat
     or old.geo_lng is distinct from new.geo_lng
     or old.geo_radius_m is distinct from new.geo_radius_m
     or old.photo_retention_days is distinct from new.photo_retention_days
     or old.name is distinct from new.name
     or old.require_inspection is distinct from new.require_inspection)
  execute function public.audit_workspaces();
