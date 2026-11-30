-- SIM-kártyák: a telefon kiosk-módjának jelszava (2026-11-30).
-- CSAK az admin látja és szerkeszti: a tábla admin-only, a menedzser nézete (car_sims_for_manager) pedig tételesen
-- felsorolt oszlopokat ad vissza, ez nincs köztük — és a manager_fields-ben sem jelölhető meg (a check csak a négy
-- kódot engedi). Új oszlop, a meglévő működésen nem változtat.
alter table public.car_sims add column if not exists kiosk_password text;
comment on column public.car_sims.kiosk_password is 'A telefon kiosk-módjának jelszava. CSAK az admin látja: a menedzser nézete (car_sims_for_manager) nem adja ki, és nem is osztható meg.';
