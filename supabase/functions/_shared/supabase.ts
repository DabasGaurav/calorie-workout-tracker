import { createClient } from 'npm:@supabase/supabase-js@2'
import type { Rpc } from './features.ts'

export const env = (k: string) => Deno.env.get(k)

// Newer projects provide named keys as JSON; older ones a single variable.
function key(named: string, legacy: string): string {
  const v = env(named)
  if (v) { const k = JSON.parse(v) as Record<string, string>; return k.default ?? Object.values(k)[0] }
  return env(legacy)!
}
const make = (k: string, headers: Record<string, string> = {}) =>
  createClient(env('SUPABASE_URL')!, k, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers } })

export const userClient = (authorization: string) => make(key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { Authorization: authorization })
export const adminClient = () => make(key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'))

export const rpcOf = (client: ReturnType<typeof make>): Rpc => async (fn, args) => {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data
}
