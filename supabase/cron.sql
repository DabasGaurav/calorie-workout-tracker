-- Run once after deploying the functions.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('nightly-reminder', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://vzwqktdsaiatvboajstm.supabase.co/functions/v1/send-reminder',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where name = 'cron_secret')),
    body := '{}'::jsonb
  );
$$);
