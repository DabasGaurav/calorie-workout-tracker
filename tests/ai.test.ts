import { describe, expect, it, vi } from 'vitest'
import { aiConfig, jsonSchema, type AIProvider, type ChatResult } from '@shared/ai'
import { chat, parseFood, weeklyReview, type Ctx } from '@shared/features'
import { FoodEstimate } from '@shared/schemas'

const roti = { name: 'Roti', qty: 2, unit: 'piece', kcal: 200, protein_g: 6, carbs_g: 36, fat_g: 3.5, fibre_g: 4 }
const good = { title: 'Roti', items: [roti], assumptions: [] }
const usage = { input: 1, output: 1 }

function ctx(structured: unknown[], turns: Partial<ChatResult>[] = [], rpc = vi.fn(async (): Promise<any> => null)) {
  const provider: AIProvider = {
    name: 'fake',
    structured: vi.fn(async () => { const v = structured.shift(); if (v instanceof Error) throw v; return { value: v, usage } }),
    chat: vi.fn(async () => ({ text: '', toolCalls: [], raw: [], usage, ...turns.shift() })),
  }
  const c: Ctx = { ai: { provider, fast: 'f', chat: 'c' }, rpc, today: '2026-12-27', log: vi.fn(async () => {}) }
  return { c, provider, rpc }
}
const call = (name: string, input: unknown) => ({ toolCalls: [{ id: '1', name, input }] })

describe('food estimates', () => {
  it('retries once when calories do not match the macros', async () => {
    const { c, provider } = ctx([{ ...good, items: [{ ...roti, kcal: 900 }] }, good])
    expect((await parseFood(c, '2 roti')).items[0].kcal).toBe(200)
    expect(provider.structured).toHaveBeenCalledTimes(2)
    expect(vi.mocked(provider.structured).mock.calls[1][0].input).toContain('rejected')
  })
  it('gives up after two bad answers and never saves', async () => {
    const { c, rpc } = ctx([{ nonsense: true }, new Error('bad json')])
    await expect(parseFood(c, 'x')).rejects.toThrow()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('sends only schema keywords the API accepts', () => {
    const s = JSON.stringify(jsonSchema(FoodEstimate))
    expect(s).not.toMatch(/"(minimum|maximum|exclusiveMinimum|maxLength|minLength|pattern|\$schema)"/)
    expect(s.match(/"type":"object"/g)!.length).toBe(s.match(/"additionalProperties":false/g)!.length)
  })
})

describe('chat', () => {
  it('proposes without saving', async () => {
    const { c, rpc } = ctx([], [call('propose_food_log', { title: 'Roti', logical_date: '2026-12-27', items: [roti] }), { text: 'Tap Log.' }])
    const r = await chat(c, [{ role: 'user', text: 'log 2 roti' }])
    expect(r.proposals).toMatchObject([{ type: 'food', data: { title: 'Roti' } }])
    expect(rpc).not.toHaveBeenCalled()
  })
  it('refuses future dates, bad input and unknown tools', async () => {
    const { c, provider } = ctx([], [call('propose_water_log', { ml: 500, logical_date: '2027-01-01' }), call('propose_water_log', { ml: -1, logical_date: '2026-12-27' }), call('delete_everything', {}), { text: 'ok' }])
    const r = await chat(c, [{ role: 'user', text: 'x' }])
    expect(r.proposals).toEqual([])
    const last = vi.mocked(provider.chat).mock.calls[3][0].messages.filter((m) => m.role === 'tool_results')
    expect(last.every((m) => 'results' in m && m.results[0].error)).toBe(true)
  })
  it('stops after a fixed number of steps', async () => {
    const { c, provider } = ctx([], Array.from({ length: 20 }, () => call('nope', {})))
    await chat(c, [{ role: 'user', text: 'x' }])
    expect(provider.chat).toHaveBeenCalledTimes(7)
  })
})

describe('weekly review', () => {
  const phase = { name: 'P', type: 'custom', start_date: '2026-01-01', series_start: '2026-01-01', end_date: null, kcal: 2000, protein_g: 100, carbs_g: 200, fat_g: 80, fibre_g: 28, water_ml: 3000 }
  const days = [21, 22, 23, 24].map((d) => ({ date: `2026-12-${d}`, entries: 3, kcal: 2000, protein_g: 100, carbs_g: 200, fat_g: 80, fibre_g: 20 }))
  const review = async (answers: unknown[], n = 4) => {
    let saved: any
    const rpc = vi.fn(async (fn: string, a: any): Promise<any> =>
      fn === 'get_app' ? { phases: [phase] } : fn === 'get_range' ? { days: days.slice(0, n), workouts: [], food_titles: [], water: [] }
        : fn === 'save_review' ? void (saved = a.p_text) : fn === 'get_review' ? { text: saved } : [])
    const x = ctx(answers, [], rpc as any)
    return { ...(await weeklyReview(x.c, '2026-12-21')), provider: x.provider }
  }
  it('uses the AI text when its numbers are real', async () => {
    expect((await review([{ text: 'Protein hit on 4 of 4 days. Fix: train.' }])).text).toBe('Protein hit on 4 of 4 days. Fix: train.')
  })
  it('falls back to the template when the AI invents numbers or fails', async () => {
    const bad = { text: 'You averaged 4321 kcal.' }
    expect((await review([bad, bad])).text).toMatch(/^Protein hit on 4 of 4 full days/)
    expect((await review([new Error('down'), new Error('down')])).text).toMatch(/^Protein hit/)
  })
  it('is rewritten only when that week changes', async () => {
    let stored: any = null, n = 3
    const rpc = vi.fn(async (fn: string, a: any): Promise<any> =>
      fn === 'get_app' ? { phases: [phase] } : fn === 'get_range' ? { days: days.slice(0, n), workouts: [], food_titles: [], water: [] }
        : fn === 'save_review' ? void (stored = { text: a.p_text, facts: Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(a.p_facts))).reverse()) }) : fn === 'get_review' ? stored : [])
    const x = ctx([{ text: 'First.' }, { text: 'Second.' }], [], rpc as any)
    expect((await weeklyReview(x.c, '2026-12-21')).text).toBe('First.')
    expect((await weeklyReview(x.c, '2026-12-21')).text).toBe('First.')
    n = 4
    expect((await weeklyReview(x.c, '2026-12-21')).text).toBe('Second.')
    expect(x.provider.structured).toHaveBeenCalledTimes(2)
  })
  it('does not call the AI when there is too little data', async () => {
    const r = await review([], 2)
    expect(r.text).toMatch(/^Only 2 full days/)
    expect(r.provider.structured).not.toHaveBeenCalled()
  })
})

it('explains a missing key or unknown provider', () => {
  expect(() => aiConfig(() => undefined)).toThrow('AI_API_KEY')
  expect(() => aiConfig((k) => (k === 'AI_PROVIDER' ? 'other' : 'x'))).toThrow('Unknown AI_PROVIDER')
})
