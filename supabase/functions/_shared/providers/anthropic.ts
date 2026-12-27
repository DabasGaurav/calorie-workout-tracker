import type { AIProvider, ChatMessage, ToolCall, Usage } from '../ai.ts'
import { jsonSchema } from '../ai.ts'

type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown }
type Reply = { content: Block[]; stop_reason: string; usage: { input_tokens: number; output_tokens: number } }

export function anthropic(key: string, baseUrl = 'https://api.anthropic.com'): AIProvider {
  async function call(body: unknown, signal: AbortSignal): Promise<Reply> {
    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const reply = (await res.json()) as Reply
    if (reply.stop_reason === 'refusal' || reply.stop_reason === 'max_tokens') throw new Error(`Anthropic stopped early: ${reply.stop_reason}`)
    return reply
  }
  const usage = (r: Reply): Usage => ({ input: r.usage.input_tokens, output: r.usage.output_tokens })
  const text = (r: Reply) => r.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')

  const toWire = (m: ChatMessage) => {
    switch (m.role) {
      case 'user': case 'assistant': return { role: m.role, content: m.text }
      case 'assistant_tools': return { role: 'assistant', content: m.raw }
      case 'tool_results': return {
        role: 'user',
        content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.error ? { is_error: true } : {}) })),
      }
    }
  }

  return {
    name: 'anthropic',
    async structured({ quick, model, system, input, schema, signal }) {
      const body = {
        model, system, max_tokens: 8000, messages: [{ role: 'user', content: input }],
        output_config: { format: { type: 'json_schema', schema: jsonSchema(schema) } },
      }
      // Thinking makes a plain estimate take 10 seconds instead of 3. Models that can't switch it off answer 400: ask normally then.
      const r = await (quick
        ? call({ ...body, thinking: { type: 'disabled' } }, signal).catch((e: Error) => { if (/^Anthropic 400/.test(e.message)) return call(body, signal); throw e })
        : call(body, signal))
      return { value: JSON.parse(text(r)), usage: usage(r) }
    },
    async chat({ model, system, messages, tools, signal }) {
      const r = await call({
        model, system, max_tokens: 8000, messages: messages.map(toWire),
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: jsonSchema(t.schema) })),
      }, signal)
      const toolCalls: ToolCall[] = r.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id!, name: b.name!, input: b.input }))
      return { text: text(r).trim(), toolCalls, raw: r.content, usage: usage(r) }
    },
  }
}
