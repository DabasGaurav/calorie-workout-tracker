-- A review is replaced when something is logged late for its week.
create or replace function save_review(w date, p_facts jsonb, p_text text) returns void language sql set search_path = public as $$
  insert into weekly_reviews (week_start, facts, text) values (w, p_facts, p_text)
  on conflict (user_id, week_start) do update set facts = excluded.facts, text = excluded.text;
$$;
