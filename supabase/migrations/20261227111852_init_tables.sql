-- Personal tracker: tables, access rules and the functions the app calls.
-- The app reads and writes ONLY through the functions below. They run as the signed-in
-- user (security invoker), so row level security applies to every one of them.

create table settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Kolkata',
  day_cutoff_hour int not null default 5 check (day_cutoff_hour between 0 and 11),
  reminder_enabled boolean not null default true,
  reminder_time time not null default '00:00',
  height_cm numeric check (height_cm between 100 and 250),
  birth_date date,
  sex text check (sex in ('male','female')),
  activity_level numeric not null default 1.55 check (activity_level between 1.2 and 1.9),
  water_quick_ml int[] not null default '{250,500}',
  created_at timestamptz not null default now()
);

-- The active phase on a date is the latest one that started on or before it, so phases
-- can never overlap or leave gaps. end_date is only the date you plan to finish.
create table phases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  type text not null check (type in ('cut','build','maintain','custom')),
  start_date date not null,
  end_date date,
  series_start date not null, -- first day of the phase; editing targets adds a row but keeps this
  kcal numeric not null check (kcal > 0),
  protein_g numeric not null check (protein_g >= 0),
  carbs_g numeric not null check (carbs_g >= 0),
  fat_g numeric not null check (fat_g >= 0),
  fibre_g numeric not null check (fibre_g >= 0),
  water_ml int not null check (water_ml >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, start_date)
);

create table saved_meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  categories text[] not null default '{}',
  sort_order int not null default 0,
  last_used_at timestamptz,
  use_count int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table saved_meal_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  saved_meal_id uuid not null references saved_meals(id) on delete cascade,
  name text not null, qty numeric not null check (qty > 0), unit text not null default '',
  kcal numeric not null check (kcal >= 0), protein_g numeric not null check (protein_g >= 0),
  carbs_g numeric not null check (carbs_g >= 0), fat_g numeric not null check (fat_g >= 0),
  fibre_g numeric not null default 0 check (fibre_g >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table food_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logical_date date not null,
  logged_at timestamptz not null default now(),
  title text not null check (length(title) between 1 and 120),
  source text not null check (source in ('saved','ai','manual','chat')),
  saved_meal_id uuid references saved_meals(id) on delete set null,
  created_at timestamptz not null default now()
);

create table food_log_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  food_log_id uuid not null references food_logs(id) on delete cascade,
  name text not null, qty numeric not null check (qty > 0), unit text not null default '',
  kcal numeric not null check (kcal >= 0), protein_g numeric not null check (protein_g >= 0),
  carbs_g numeric not null check (carbs_g >= 0), fat_g numeric not null check (fat_g >= 0),
  fibre_g numeric not null default 0 check (fibre_g >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logical_date date not null,
  ml int not null check (ml between 1 and 5000),
  created_at timestamptz not null default now()
);

create table weigh_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logical_date date not null,
  weight_kg numeric not null check (weight_kg between 25 and 300),
  waist_cm numeric check (waist_cm between 30 and 250),
  created_at timestamptz not null default now(),
  unique (user_id, logical_date)
);

create table exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  muscle_group text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index exercises_name on exercises (user_id, lower(name));

create table routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  start_date date, end_date date,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index routines_one_active on routines (user_id) where active;

create table routine_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  routine_id uuid not null references routines(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table routine_session_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id uuid not null references routine_sessions(id) on delete cascade,
  exercise_id uuid not null references exercises(id) on delete cascade,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (session_id, exercise_id)
);

create table workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logical_date date not null,
  kind text not null check (kind in ('gym','cardio','sport')),
  title text not null check (length(title) between 1 and 120),
  routine_session_id uuid references routine_sessions(id) on delete set null,
  duration_min numeric check (duration_min > 0 and duration_min <= 1440),
  distance_km numeric check (distance_km > 0),
  kcal_burned numeric check (kcal_burned >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create table top_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workout_id uuid not null references workouts(id) on delete cascade,
  exercise_id uuid not null references exercises(id),
  weight_kg numeric not null check (weight_kg >= 0),
  reps int not null check (reps between 1 and 1000),
  created_at timestamptz not null default now(),
  unique (workout_id, exercise_id)
);

create table weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  facts jsonb not null,
  text text not null,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  device_label text,
  created_at timestamptz not null default now()
);

create table reminder_sends (
  user_id uuid not null references auth.users(id) on delete cascade,
  logical_date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, logical_date)
);

create table ai_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  feature text not null, provider text not null, model text not null,
  input_tokens int not null default 0, output_tokens int not null default 0,
  ok boolean not null,
  created_at timestamptz not null default now()
);

create index on food_logs (user_id, logical_date);
create index on food_log_items (food_log_id);
create index on saved_meal_items (saved_meal_id);
create index on water_logs (user_id, logical_date);
create index on workouts (user_id, logical_date);
create index on top_sets (exercise_id);
create index on routine_sessions (routine_id);
create index on ai_calls (user_id, created_at);

-- Access: only the owner, on every table.
do $$
declare t text;
begin
  foreach t in array array['settings','phases','saved_meals','saved_meal_items','food_logs','food_log_items',
    'water_logs','weigh_ins','exercises','routines','routine_sessions','routine_session_exercises','workouts',
    'top_sets','weekly_reviews','push_subscriptions','reminder_sends','ai_calls'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy owner_only on %I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;
