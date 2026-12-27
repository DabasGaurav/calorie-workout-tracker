---------------------------------------------------------------- reading

create function get_app() returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'user_id' - 'created_at' from settings s),
    'phases', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' - 'created_at' order by start_date), '[]') from phases p),
    'meals', (select coalesce(jsonb_agg((to_jsonb(m) - 'user_id') || jsonb_build_object('items',
        (select coalesce(jsonb_agg(to_jsonb(i) - 'user_id' - 'created_at' - 'saved_meal_id' order by i.sort_order), '[]')
           from saved_meal_items i where i.saved_meal_id = m.id)) order by m.sort_order, m.created_at), '[]') from saved_meals m),
    'exercises', (select coalesce(jsonb_agg(to_jsonb(e) - 'user_id' - 'created_at' order by lower(name)), '[]') from exercises e),
    'routines', (select coalesce(jsonb_agg((to_jsonb(r) - 'user_id') || jsonb_build_object('sessions',
        (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'exercise_ids',
            (select coalesce(jsonb_agg(x.exercise_id order by x.sort_order), '[]')
               from routine_session_exercises x where x.session_id = s.id)) order by s.sort_order), '[]')
           from routine_sessions s where s.routine_id = r.id)) order by r.active desc, r.created_at desc), '[]') from routines r)
  );
$$;

create function get_day(d date) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'date', d,
    'food', (select coalesce(jsonb_agg((to_jsonb(f) - 'user_id' - 'created_at') || jsonb_build_object('items',
        (select coalesce(jsonb_agg(to_jsonb(i) - 'user_id' - 'created_at' - 'food_log_id' order by i.sort_order), '[]')
           from food_log_items i where i.food_log_id = f.id)) order by f.logged_at, f.created_at), '[]')
      from food_logs f where f.logical_date = d),
    'water', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'ml', w.ml) order by w.created_at), '[]')
      from water_logs w where w.logical_date = d),
    'workouts', (select coalesce(jsonb_agg((to_jsonb(k) - 'user_id') || jsonb_build_object('sets',
        (select coalesce(jsonb_agg(jsonb_build_object('exercise_id', t.exercise_id, 'name', e.name,
            'weight_kg', t.weight_kg, 'reps', t.reps) order by t.created_at, e.name), '[]')
           from top_sets t join exercises e on e.id = t.exercise_id where t.workout_id = k.id)) order by k.created_at), '[]')
      from workouts k where k.logical_date = d)
  );
$$;

create function get_range(d1 date, d2 date) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'days', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date), '[]') from (
        select f.logical_date as date, count(distinct f.id) as entries,
          coalesce(sum(i.kcal),0) as kcal, coalesce(sum(i.protein_g),0) as protein_g, coalesce(sum(i.carbs_g),0) as carbs_g,
          coalesce(sum(i.fat_g),0) as fat_g, coalesce(sum(i.fibre_g),0) as fibre_g
        from food_logs f left join food_log_items i on i.food_log_id = f.id
        where f.logical_date between d1 and d2 group by 1) x),
    'water', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date), '[]') from (
        select logical_date as date, sum(ml) as ml from water_logs where logical_date between d1 and d2 group by 1) x),
    'workouts', (select coalesce(jsonb_agg(to_jsonb(k) - 'user_id' - 'created_at' order by k.logical_date, k.created_at), '[]')
        from workouts k where k.logical_date between d1 and d2),
    'food_titles', (select coalesce(jsonb_agg(jsonb_build_object('date', f.logical_date, 'title', f.title) order by f.logged_at), '[]')
        from food_logs f where f.logical_date between d1 and d2)
  );
$$;

create function get_body(since date) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'date', logical_date, 'weight_kg', weight_kg, 'waist_cm', waist_cm)
    order by logical_date), '[]') from weigh_ins where logical_date >= since;
$$;

create function get_sets(since date) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('exercise_id', t.exercise_id, 'name', e.name, 'date', k.logical_date,
      'workout_id', k.id, 'weight_kg', t.weight_kg, 'reps', t.reps) order by k.logical_date, k.created_at), '[]')
  from top_sets t join workouts k on k.id = t.workout_id join exercises e on e.id = t.exercise_id
  where k.logical_date >= since;
$$;

create function get_recent_items() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(x) - 'created_at'), '[]') from (
    select distinct on (lower(i.name), lower(i.unit)) i.name, i.qty, i.unit, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fibre_g, i.created_at
    from food_log_items i where i.created_at > now() - interval '90 days'
    order by lower(i.name), lower(i.unit), i.created_at desc) x;
$$;

create function get_review(w date) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('week_start', week_start, 'text', text, 'facts', facts) from weekly_reviews where week_start = w;
$$;

create function first_log_date() returns date language sql stable set search_path = public as $$
  select least((select min(logical_date) from food_logs), (select min(logical_date) from workouts));
$$;

---------------------------------------------------------------- writing

create function save_settings(p jsonb) returns void language plpgsql set search_path = public as $$
declare c settings;
begin
  -- Fails here, not at midnight, if the time zone is wrong.
  if p ? 'timezone' then perform now() at time zone (p->>'timezone'); end if;
  insert into settings (user_id) values (auth.uid()) on conflict do nothing;
  select * into c from settings where user_id = auth.uid();
  c := jsonb_populate_record(c, p - 'user_id' - 'created_at');
  update settings set timezone = c.timezone, day_cutoff_hour = c.day_cutoff_hour, reminder_enabled = c.reminder_enabled,
    reminder_time = c.reminder_time, height_cm = c.height_cm, birth_date = c.birth_date, sex = c.sex,
    activity_level = c.activity_level, water_quick_ml = c.water_quick_ml where user_id = auth.uid();
end $$;

create function save_phase(p jsonb) returns void language sql set search_path = public as $$
  insert into phases (name, type, start_date, end_date, series_start, kcal, protein_g, carbs_g, fat_g, fibre_g, water_ml)
  values (p->>'name', p->>'type', (p->>'start_date')::date, (p->>'end_date')::date,
    coalesce((p->>'series_start')::date, (p->>'start_date')::date), (p->>'kcal')::numeric, (p->>'protein_g')::numeric,
    (p->>'carbs_g')::numeric, (p->>'fat_g')::numeric, (p->>'fibre_g')::numeric, (p->>'water_ml')::int)
  on conflict (user_id, start_date) do update set name = excluded.name, type = excluded.type, end_date = excluded.end_date,
    series_start = excluded.series_start, kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g,
    fat_g = excluded.fat_g, fibre_g = excluded.fibre_g, water_ml = excluded.water_ml;
$$;

create function save_meal(p jsonb) returns void language plpgsql set search_path = public as $$
declare mid uuid := (p->>'id')::uuid;
begin
  insert into saved_meals (id, name, categories, sort_order, archived)
  values (mid, p->>'name', array(select jsonb_array_elements_text(coalesce(p->'categories', '[]'))),
    coalesce((p->>'sort_order')::int, 1000), coalesce((p->>'archived')::boolean, false))
  on conflict (id) do update set name = excluded.name, categories = excluded.categories, archived = excluded.archived;
  delete from saved_meal_items where saved_meal_id = mid;
  insert into saved_meal_items (saved_meal_id, name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g, sort_order)
  select mid, i->>'name', (i->>'qty')::numeric, coalesce(i->>'unit',''), (i->>'kcal')::numeric, (i->>'protein_g')::numeric,
    (i->>'carbs_g')::numeric, (i->>'fat_g')::numeric, coalesce((i->>'fibre_g')::numeric, 0), n
  from jsonb_array_elements(p->'items') with ordinality as t(i, n);
end $$;

create function save_food_log(p jsonb) returns void language plpgsql set search_path = public as $$
declare fid uuid := (p->>'id')::uuid; is_new boolean;
begin
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'A food entry needs at least one item'; end if;
  is_new := not exists (select 1 from food_logs where id = fid);
  insert into food_logs (id, logical_date, logged_at, title, source, saved_meal_id)
  values (fid, (p->>'logical_date')::date, coalesce((p->>'logged_at')::timestamptz, now()), p->>'title', p->>'source',
    (select id from saved_meals where id = (p->>'saved_meal_id')::uuid))
  on conflict (id) do update set logical_date = excluded.logical_date, title = excluded.title;
  delete from food_log_items where food_log_id = fid;
  insert into food_log_items (food_log_id, name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g, sort_order)
  select fid, i->>'name', (i->>'qty')::numeric, coalesce(i->>'unit',''), (i->>'kcal')::numeric, (i->>'protein_g')::numeric,
    (i->>'carbs_g')::numeric, (i->>'fat_g')::numeric, coalesce((i->>'fibre_g')::numeric, 0), n
  from jsonb_array_elements(p->'items') with ordinality as t(i, n);
  if is_new then
    update saved_meals set last_used_at = now(), use_count = use_count + 1 where id = (p->>'saved_meal_id')::uuid;
  end if;
end $$;

create function delete_food_log(p_id uuid) returns void language sql set search_path = public as $$ delete from food_logs where id = p_id; $$;

create function add_water(p_id uuid, d date, p_ml int) returns void language sql set search_path = public as $$
  insert into water_logs (id, logical_date, ml) values (p_id, d, p_ml) on conflict (id) do nothing;
$$;
create function delete_water(p_id uuid) returns void language sql set search_path = public as $$ delete from water_logs where id = p_id; $$;

create function save_weigh_in(d date, kg numeric, waist numeric default null) returns void language sql set search_path = public as $$
  insert into weigh_ins (logical_date, weight_kg, waist_cm) values (d, kg, waist)
  on conflict (user_id, logical_date) do update set weight_kg = excluded.weight_kg, waist_cm = coalesce(excluded.waist_cm, weigh_ins.waist_cm);
$$;
create function delete_weigh_in(p_id uuid) returns void language sql set search_path = public as $$ delete from weigh_ins where id = p_id; $$;

create function save_exercise(p jsonb) returns void language sql set search_path = public as $$
  insert into exercises (id, name, muscle_group, archived)
  values ((p->>'id')::uuid, trim(p->>'name'), p->>'muscle_group', coalesce((p->>'archived')::boolean, false))
  on conflict (id) do update set name = excluded.name, muscle_group = excluded.muscle_group, archived = excluded.archived;
$$;

create function save_routine(p jsonb) returns void language plpgsql set search_path = public as $$
declare rid uuid := (p->>'id')::uuid; is_active boolean := coalesce((p->>'active')::boolean, false);
begin
  if is_active then update routines set active = false where active and id <> rid; end if;
  insert into routines (id, name, start_date, end_date, active)
  values (rid, p->>'name', (p->>'start_date')::date, (p->>'end_date')::date, is_active)
  on conflict (id) do update set name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date, active = excluded.active;
  delete from routine_sessions where routine_id = rid
    and id not in (select (s->>'id')::uuid from jsonb_array_elements(p->'sessions') s);
  insert into routine_sessions (id, routine_id, name, sort_order)
  select (s->>'id')::uuid, rid, s->>'name', n from jsonb_array_elements(p->'sessions') with ordinality as t(s, n)
  on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order;
  delete from routine_session_exercises where session_id in (select id from routine_sessions where routine_id = rid);
  insert into routine_session_exercises (session_id, exercise_id, sort_order)
  select (s->>'id')::uuid, e::uuid, n from jsonb_array_elements(p->'sessions') s,
    jsonb_array_elements_text(s->'exercise_ids') with ordinality as t(e, n);
end $$;
create function delete_routine(p_id uuid) returns void language sql set search_path = public as $$ delete from routines where id = p_id; $$;

create function save_workout(p jsonb) returns void language plpgsql set search_path = public as $$
declare wid uuid := (p->>'id')::uuid;
begin
  insert into workouts (id, logical_date, kind, title, routine_session_id, duration_min, distance_km, kcal_burned, notes)
  values (wid, (p->>'logical_date')::date, p->>'kind', p->>'title',
    (select id from routine_sessions where id = (p->>'routine_session_id')::uuid),
    (p->>'duration_min')::numeric, (p->>'distance_km')::numeric, (p->>'kcal_burned')::numeric, p->>'notes')
  on conflict (id) do update set logical_date = excluded.logical_date, title = excluded.title, kind = excluded.kind,
    duration_min = excluded.duration_min, distance_km = excluded.distance_km, kcal_burned = excluded.kcal_burned, notes = excluded.notes;
  delete from top_sets where workout_id = wid;
  insert into top_sets (workout_id, exercise_id, weight_kg, reps, created_at)
  select wid, (s->>'exercise_id')::uuid, (s->>'weight_kg')::numeric, (s->>'reps')::int, now() + n * interval '1 microsecond'
  from jsonb_array_elements(coalesce(p->'sets', '[]')) with ordinality as t(s, n);
end $$;
create function delete_workout(p_id uuid) returns void language sql set search_path = public as $$ delete from workouts where id = p_id; $$;

create function save_push(p jsonb) returns void language sql set search_path = public as $$
  insert into push_subscriptions (endpoint, keys, device_label) values (p->>'endpoint', p->'keys', p->>'device_label')
  on conflict (endpoint) do update set keys = excluded.keys, device_label = excluded.device_label;
$$;
create function delete_push(p_endpoint text) returns void language sql set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint;
$$;
create function get_push() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', keys, 'device_label', device_label)), '[]') from push_subscriptions;
$$;

create function save_review(w date, p_facts jsonb, p_text text) returns void language sql set search_path = public as $$
  insert into weekly_reviews (week_start, facts, text) values (w, p_facts, p_text) on conflict do nothing;
$$;

create function log_ai_call(p jsonb) returns void language sql set search_path = public as $$
  insert into ai_calls (feature, provider, model, input_tokens, output_tokens, ok)
  values (p->>'feature', p->>'provider', p->>'model', (p->>'input_tokens')::int, (p->>'output_tokens')::int, (p->>'ok')::boolean);
$$;
create function ai_usage(since timestamptz) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('calls', count(*), 'input_tokens', coalesce(sum(input_tokens),0), 'output_tokens', coalesce(sum(output_tokens),0))
  from ai_calls where created_at >= since;
$$;

-- First sign-in: settings, first phase and starter meals. Does nothing if already set up.
create function bootstrap(p jsonb) returns boolean language plpgsql set search_path = public as $$
declare m jsonb;
begin
  insert into settings (user_id) values (auth.uid()) on conflict do nothing;
  if not found then return false; end if;
  perform save_phase(p->'phase');
  for m in select * from jsonb_array_elements(p->'meals') loop perform save_meal(m); end loop;
  return true;
end $$;

---------------------------------------------------------------- nightly reminder (server only)

-- Returns everyone whose reminder is due now and marks it sent in the same step, so it can't repeat.
create function claim_due_reminders(p_now timestamptz default now()) returns jsonb language plpgsql set search_path = public as $$
declare r record; out jsonb := '[]'; local_now timestamp; d date; due timestamp;
begin
  for r in select * from settings s where reminder_enabled
      and exists (select 1 from push_subscriptions x where x.user_id = s.user_id) loop
    local_now := p_now at time zone r.timezone;
    d := (local_now - make_interval(hours => r.day_cutoff_hour))::date;
    -- A time before the cutoff (midnight) belongs to the end of the day that started the morning before.
    due := d + r.reminder_time + case when extract(hour from r.reminder_time) < r.day_cutoff_hour then interval '1 day' else interval '0' end;
    -- The 30 minute window stops a late burst after an outage or a settings change.
    if local_now < due or local_now >= due + interval '30 minutes' then continue; end if;
    insert into reminder_sends values (r.user_id, d) on conflict do nothing;
    if not found then continue; end if;
    out := out || jsonb_build_object('user_id', r.user_id, 'date', d,
      'entries', (select count(*) from food_logs f where f.user_id = r.user_id and f.logical_date = d),
      'kcal', (select coalesce(sum(i.kcal),0) from food_logs f join food_log_items i on i.food_log_id = f.id where f.user_id = r.user_id and f.logical_date = d),
      'protein_g', (select coalesce(sum(i.protein_g),0) from food_logs f join food_log_items i on i.food_log_id = f.id where f.user_id = r.user_id and f.logical_date = d),
      'phase', (select to_jsonb(h) from phases h where h.user_id = r.user_id and h.start_date <= d order by h.start_date desc limit 1),
      'subscriptions', (select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', keys)) from push_subscriptions x where x.user_id = r.user_id));
  end loop;
  return out;
end $$;

create function release_reminder(p_user uuid, d date) returns void language sql set search_path = public as $$
  delete from reminder_sends where user_id = p_user and logical_date = d;
$$;
create function drop_push(p_endpoint text) returns void language sql set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('get_app','get_day','get_range','get_body','get_sets','get_recent_items','get_review','first_log_date',
        'save_settings','save_phase','save_meal','save_food_log','delete_food_log','add_water','delete_water','save_weigh_in',
        'delete_weigh_in','save_exercise','save_routine','delete_routine','save_workout','delete_workout','save_push','delete_push',
        'get_push','save_review','log_ai_call','ai_usage','bootstrap','claim_due_reminders','release_reminder','drop_push') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^(public\.)?(claim_due_reminders|release_reminder|drop_push)\(' then
      execute format('grant execute on function %s to service_role', f);
    else
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;

---------------------------------------------------------------- server keys

-- Keys the server makes for itself, so nobody has to create, copy or see them.
-- No policies and no grants to app users: only server functions can read this table.
create table app_secrets (name text primary key, value text not null, created_at timestamptz not null default now());
alter table app_secrets enable row level security;
revoke all on app_secrets from public, anon, authenticated;
grant select, insert on app_secrets to service_role;

insert into app_secrets (name, value) values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create function get_server_keys() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(name, value), '{}') from app_secrets;
$$;
-- Both keys go in as one row, so two first calls at once can't mix their halves.
create function init_push_keys(p_value text) returns void language sql set search_path = public as $$
  insert into app_secrets (name, value) values ('vapid', p_value) on conflict do nothing;
$$;
revoke all on function get_server_keys() from public, anon, authenticated;
revoke all on function init_push_keys(text) from public, anon, authenticated;
grant execute on function get_server_keys() to service_role;
grant execute on function init_push_keys(text) to service_role;
