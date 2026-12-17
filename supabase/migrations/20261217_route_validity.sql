-- Járat érvényessége (2026-12-17): mettől meddig él egy járat. A nap a BEOSZTÁS napja (munkanap, work_date):
-- az előző este induló éjszakai kör is a másnaphoz tartozik. Üres = nincs korlát (a meglévő járatok így maradnak).
-- A beosztásban, a figyelmeztetésekben és a futár járat-kérdésében csak az adott napon érvényes járat szerepel.
alter table public.route_names add column if not exists valid_from date, add column if not exists valid_to date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'route_names_valid_range') then
    alter table public.route_names add constraint route_names_valid_range check (valid_from is null or valid_to is null or valid_from <= valid_to);
  end if;
end $$;

do $$
declare d text; n text;
begin
  -- a futár járat-kérdése: csak a munkanapján érvényes járatok
  d := pg_get_functiondef('public.route_question()'::regprocedure);
  if position('r.valid_from' in d) = 0 then
    n := replace(d, 'r.active and not r.is_relief', 'r.active and not r.is_relief and (r.valid_from is null or r.valid_from <= t.o_day) and (r.valid_to is null or r.valid_to >= t.o_day)');
    if n = d then raise exception 'route_question: nem várt törzs'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.claim_route(uuid)'::regprocedure);
  if position('valid_from' in d) = 0 then
    n := replace(d, 'workspace_id = t.o_ws and active;', 'workspace_id = t.o_ws and active and (valid_from is null or valid_from <= t.o_day) and (valid_to is null or valid_to >= t.o_day);');
    if n = d then raise exception 'claim_route: nem várt törzs'; end if;
    execute n;
  end if;
end $$;
