import { z } from 'npm:zod@4'
import { anthropic } from './providers/anthropic.ts'

// Feature code only ever sees this interface. To add a provider: write one file in
// providers/ that returns an AIProvider, and add it to the list below.

export type Usage = { input: number; output: number }
export type ToolDef = { name: string; description: string; schema: z.ZodType }
export type ToolCall = { id: string; name: string; input: unknown }
export type ChatMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string }
  | { role: 'assistant_tools'; raw: unknown } // the provider's own turn, passed back untouched
  | { role: 'tool_results'; results: { id: string; content: string; error?: boolean }[] }
export type ChatResult = { text: string; toolCalls: ToolCall[]; raw: unknown; usage: Usage }

export interface AIProvider {
  name: string
  /** quick: answer fast with little deliberation, for simple parsing. */
  structured(req: { quick?: boolean; model: string; system: string; input: string; schema: z.ZodType; signal: AbortSignal }): Promise<{ value: unknown; usage: Usage }>
  chat(req: { model: string; system: string; messages: ChatMessage[]; tools: ToolDef[]; signal: AbortSignal }): Promise<ChatResult>
}

const providers: Record<string, (key: string, baseUrl?: string) => AIProvider> = { anthropic }

export type AIConfig = { provider: AIProvider; fast: string; chat: string }

export function aiConfig(env: (k: string) => string | undefined): AIConfig {
  const name = env('AI_PROVIDER') || 'anthropic'
  const key = env('AI_API_KEY')
  if (!providers[name]) throw new Error(`Unknown AI_PROVIDER "${name}"`)
  if (!key) throw new Error('AI_API_KEY is not set')
  return {
    provider: providers[name](key, env('AI_BASE_URL')),
    fast: env('AI_MODEL_FAST') || 'claude-haiku-5-5',
    chat: env('AI_MODEL_CHAT') || 'claude-sonnet-5-6',
  }
}

/** JSON schema with only the keywords providers accept. Zod still checks the full rules on the reply. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const drop = new Set(['$schema', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'pattern', 'maxItems'])
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean)
    if (!v || typeof v !== 'object') return v
    const o = Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k)).map(([k, x]) => [k, clean(x)]))
    if (o.type === 'object') o.additionalProperties = false
    return o
  }
  return clean(z.toJSONSchema(schema)) as Record<string, unknown>
}
