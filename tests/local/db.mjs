// An in-process Postgres with the same roles and auth.uid() that Supabase provides.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../../supabase/migrations/', import.meta.url)
export const USER = '00000000-0000-0000-0000-000000000001'
export const OTHER = '00000000-0000-0000-0000-000000000002'

export async function openDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    insert into auth.users values ('${USER}'), ('${OTHER}');`)
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'))

  const types = {}
  for (const r of (await db.query(`select p.proname, p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types
    from pg_proc p where pronamespace = 'public'::regnamespace`)).rows) types[r.proname] = Object.fromEntries((r.names ?? []).map((n, i) => [n, r.types[i]]))

  const as = (role, user, f) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ sub: user, role }) : ''])
    await tx.exec(`set local role ${role}`)
    return f(tx)
  })
  /** Calls a function the way PostgREST does: named arguments, JSON result. */
  const rpc = (fn, args = {}, { role = 'authenticated', user = USER } = {}) => as(role, user, async (tx) => {
    const t = types[fn]
    if (!t) throw new Error(`No function ${fn}`)
    const names = Object.keys(args).filter((n) => args[n] !== undefined)
    for (const n of names) if (!t[n]) throw new Error(`${fn} has no argument ${n}`)
    const values = names.map((n) => (args[n] === null ? null : t[n] === 'jsonb' ? JSON.stringify(args[n]) : String(args[n])))
    const r = await tx.query(`select to_jsonb(x) as r from (select ${fn}(${names.map((n, i) => `${n} => $${i + 1}::text::${t[n]}`).join(', ')}) as x) q`, values)
    return r.rows[0].r === '' ? null : r.rows[0].r
  })
  return { db, as, rpc }
}
