import { describe, expect, it } from 'vitest'
import {
  addDays, averages, changeText, isPlausible, logicalDate, onlyKnownNumbers, phaseAdvice, phaseFor, reminderText, reviewFacts, reviewTemplate,
  scaleItem, strength, suggestTargets, sumItems, weekStart, weightSentence, weightTrend, type DayTotal, type Phase, type SetRow, type WeighIn,
} from '@shared/logic'
import { starter } from '../src/seed'

const IST = 'Asia/Kolkata'
const phase = (o: Partial<Phase> = {}): Phase => ({ name: 'P', type: 'custom', start_date: '2026-01-01', end_date: null, series_start: '2026-01-01', kcal: 2000, protein_g: 100, carbs_g: 200, fat_g: 80, fibre_g: 28, water_ml: 3000, ...o })
const day = (date: string, kcal: number, protein_g = 100): DayTotal => ({ date, entries: kcal ? 2 : 0, kcal, protein_g, carbs_g: 100, fat_g: 50, fibre_g: 20 })
const set = (date: string, weight_kg: number, reps: number, exercise_id = 'bench'): SetRow => ({ exercise_id, name: exercise_id, date, workout_id: date + exercise_id, weight_kg, reps })
const weigh = (date: string, weight_kg: number): WeighIn => ({ date, weight_kg, waist_cm: null })

describe('logical day', () => {
  it('ends at 5 am local time', () => {
    expect(logicalDate(new Date('2026-12-28T04:59:59+05:30'), IST, 5)).toBe('2026-12-27')
    expect(logicalDate(new Date('2026-12-28T05:00:00+05:30'), IST, 5)).toBe('2026-12-28')
    expect(logicalDate(new Date('2026-12-28T00:00:00+05:30'), IST, 5)).toBe('2026-12-27')
  })
  it('crosses month and year ends, and respects the cutoff and time zone', () => {
    expect(logicalDate(new Date('2027-01-01T01:30:00+05:30'), IST, 5)).toBe('2026-12-31')
    expect(logicalDate(new Date('2027-01-01T01:30:00+05:30'), IST, 0)).toBe('2027-01-01')
    expect(logicalDate(new Date('2026-12-28T04:59:59+05:30'), 'UTC', 5)).toBe('2026-12-27')
  })
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-27')).toBe('2026-12-21')
    expect(weekStart('2026-12-28')).toBe('2026-12-28')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  })
})

describe('nutrition', () => {
  const roti = { name: 'Roti', qty: 3, unit: 'piece', kcal: 300, protein_g: 9, carbs_g: 54, fat_g: 5, fibre_g: 7 }
  it('scales a whole line by quantity', () => {
    expect(scaleItem(roti, 2)).toMatchObject({ qty: 2, kcal: 200, protein_g: 6, carbs_g: 36, fat_g: 3.3 })
    expect(scaleItem(roti, 0)).toBe(roti)
    expect(roti.qty).toBe(3)
  })
  it('rejects calories that do not match the macros', () => {
    expect(isPlausible(roti)).toBe(true)
    expect(isPlausible({ ...roti, kcal: 600 })).toBe(false)
    expect(isPlausible({ ...roti, protein_g: -1 })).toBe(false)
    expect(isPlausible({ kcal: 15, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 })).toBe(true)
  })
  it('has starter meals that match the diet plan', () => {
    const total = (n: string) => sumItems(starter('2026-12-27').meals.find((m) => m.name === n)!.items)
    expect(total('Eggs + oats')).toMatchObject({ kcal: 735, protein_g: 40, carbs_g: 88, fat_g: 25 })
    const full = sumItems(['Eggs + oats', 'Grilled chicken plate', 'Peanut butter toast', 'Roti + paneer dinner', 'Milk + makhana'].map(total))
    expect(full).toEqual({ kcal: 2725, protein_g: 155, carbs_g: 299, fat_g: 101, fibre_g: 35 })
    for (const m of starter('2026-12-27').meals) for (const i of m.items) expect(isPlausible(i), i.name).toBe(true)
  })
})

describe('phases and averages', () => {
  const phases = [phase({ start_date: '2026-02-01', name: 'New', kcal: 3000, protein_g: 150 }), phase({ name: 'Old' })]
  it('uses the phase that was active on the date', () => {
    expect(phaseFor(phases, '2026-01-31')!.name).toBe('Old')
    expect(phaseFor(phases, '2026-02-01')!.name).toBe('New')
    expect(phaseFor(phases, '2025-12-01')!.name).toBe('Old')
    expect(phaseFor([], '2026-01-01')).toBeNull()
  })
  it('leaves out incomplete days', () => {
    const a = averages([day('2026-01-10', 2000, 100), day('2026-01-11', 1200, 60), day('2026-01-12', 1199, 10), day('2026-01-13', 0, 0)], phases)
    expect(a).toMatchObject({ completeDays: 2, loggedDays: 3, proteinHit: 1, kcalNear: 1 })
    expect(a.avg.kcal).toBe(1600)
    expect(a.avg.protein_g).toBe(80)
    expect(averages([], phases).avg.kcal).toBe(0)
  })
  it('judges each day against its own phase', () => {
    expect(averages([day('2026-01-31', 2000), day('2026-02-01', 3000, 150)], phases)).toMatchObject({ kcalNear: 2, proteinHit: 2, target: { kcal: 2500 } })
  })
  it('suggests targets, never below resting use', () => {
    const b = { weight_kg: 74, height_cm: 180, age: 27, sex: 'male' as const, activity: 1.55 }
    const m = suggestTargets('maintain', b), c = suggestTargets('cut', b)
    expect(m.bmr).toBe(1735)
    expect(m.kcal).toBe(2700)
    expect(c.kcal).toBe(2275)
    expect(c.protein_g).toBe(163)
    expect(Math.abs(c.protein_g * 4 + c.carbs_g * 4 + c.fat_g * 9 - c.kcal)).toBeLessThan(5)
    expect(suggestTargets('cut', { ...b, activity: 1.2 }).kcal).toBeGreaterThanOrEqual(1725)
  })
})

describe('weight', () => {
  const rows = (kg: number[]) => kg.map((k, i) => weigh(addDays('2026-01-01', i * 7), k))
  it('waits for six weigh-ins', () => {
    const t = weightTrend(rows([74, 73.5]), 'cut')
    expect(t).toEqual({ enough: false, count: 2 })
    expect(weightSentence(t, 'cut')).toContain('4 more weigh-ins')
  })
  it('compares the last three with the three before', () => {
    const t = weightTrend(rows([80, 74, 74, 74, 73, 73, 73]), 'cut')
    expect(t).toMatchObject({ enough: true, change_kg: -1, weeks: 3, status: 'on_track' })
    expect(weightSentence(t, 'cut')).toBe('Down 1 kg in 3 weeks. On track for this cut.')
    expect(weightTrend(rows([74, 74, 74, 73, 73, 73]), 'build')).toMatchObject({ status: 'too_low' })
    expect(weightTrend(rows([74, 74, 74, 73, 73, 73]), 'custom')).toMatchObject({ status: 'none' })
  })
  it('suggests one small change only after three weeks', () => {
    const p = phase({ type: 'cut' })
    expect(phaseAdvice(p, rows([74, 74, 74, 74, 74, 74]), '2026-02-10')).toMatchObject({ delta: -125 })
    expect(phaseAdvice(p, rows([74, 74, 74, 74, 74, 74]), '2026-01-20')).toBeNull()
    expect(phaseAdvice(p, rows([74, 74, 74, 73, 73, 73]), '2026-02-10')).toBeNull()
  })
})

describe('strength', () => {
  const today = '2026-03-31'
  it('reports direction against last week and last month', () => {
    const [s] = strength([set('2026-02-20', 60, 8), set('2026-03-20', 62.5, 8), set('2026-03-30', 62.5, 8)], today)
    expect(s.week).toMatchObject({ dir: 'flat' })
    expect(s.month).toMatchObject({ dir: 'up' })
    expect(changeText(s.month!, 'month')).toBe('up 2.5 kg on last month')
    expect(changeText(s.week!, 'week')).toBe('flat on last week')
  })
  it('sees more reps at the same or less weight as progress', () => {
    const [s] = strength([set('2026-03-20', 60, 6), set('2026-03-30', 60, 9)], today)
    expect(changeText(s.week!, 'week')).toBe('up 3 reps on last week')
    const [d] = strength([set('2026-03-20', 60, 12), set('2026-03-30', 62.5, 5)], today)
    expect(changeText(d.week!, 'week')).toBe('down 7 reps on last week')
  })
  it('compares bodyweight sets by reps', () => {
    const [s] = strength([set('2026-03-20', 0, 8), set('2026-03-30', 0, 10)], today)
    expect(s.week!.dir).toBe('up')
  })
  it('flags a stall and hides old lifts', () => {
    const flat = ['2026-03-05', '2026-03-12', '2026-03-19', '2026-03-26'].map((d) => set(d, 60, 8))
    expect(strength(flat, today)[0].stalled).toBe(true)
    expect(strength([...flat.slice(0, 3), set('2026-03-26', 65, 8)], today)[0].stalled).toBe(false)
    expect(strength([set('2026-01-05', 60, 8)], today)).toEqual([])
  })
})

describe('review and reminder', () => {
  const base = { week: '2026-01-05', phases: [phase()], workouts: [], weighIns: [], sets: [], titles: [{ date: '2026-01-06', title: 'Rajma rice' }] }
  const week = [0, 1, 2, 3].map((i) => day(addDays('2026-01-05', i), 2000, i === 1 ? 60 : 100))
  it('names the low-protein day and its meals', () => {
    const f = reviewFacts({ ...base, days: [...week, day('2026-01-12', 5000)] })
    expect(f).toMatchObject({ days_logged: 4, days_complete: 4, days_empty: 3, days_protein_hit: 3, low_protein_days: [{ weekday: 'Tuesday', protein_g: 60, meals: ['Rajma rice'] }] })
    const text = reviewTemplate(f)
    expect(text).toContain('Protein hit on 3 of 4 full days.')
    expect(text).toContain('Fix:')
  })
  it('says when there is too little to judge', () => {
    expect(reviewTemplate(reviewFacts({ ...base, days: week.slice(0, 2) }))).toMatch(/^Only 2 full days/)
  })
  it('catches invented numbers', () => {
    expect(onlyKnownNumbers('Averaged 2,725 kcal over 5 days.', { a: 2725, b: 5 })).toBe(true)
    expect(onlyKnownNumbers('Averaged 2,800 kcal.', { a: 2725 })).toBe(false)
  })
  it('matches the reminder to the day', () => {
    expect(reminderText({ entries: 0, kcal: 0, protein_g: 0 }, phase())).toMatch(/^No food logged/)
    expect(reminderText({ entries: 2, kcal: 1500, protein_g: 60 }, phase())).toBe("Missing a meal? You're at 1,500 of 2,000 kcal.")
    expect(reminderText({ entries: 4, kcal: 1950, protein_g: 98 }, phase())).toBe('All logged. 1,950 kcal, protein 98 g.')
  })
})
