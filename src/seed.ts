import type { Item } from '@shared/logic'

// Meal totals come from my diet plan. The split per item and all fibre values are estimates.
// [name, qty, unit, kcal, protein, carbs, fat, fibre]
type Row = [string, number, string, number, number, number, number, number]
const MEALS: [string, string[], Row[]][] = [
  ["Eggs + oats", ["breakfast"], [
    ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
    ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
    ["Oats", 50, "g", 195, 6, 34, 3, 5],
    ["Toned milk", 250, "ml", 150, 8, 12, 8, 0],
    ["Banana", 1, "piece", 110, 1, 28, 0.5, 3],
    ["Raisins", 1, "tbsp", 40, 0, 10, 0, 0.5],
    ["Cashews/almonds", 6, "piece", 45, 1.5, 2.5, 3.5, 0.5],
  ]],
  ["Eggs + masala dosa", ["breakfast"], [
    ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
    ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
    ["Masala dosa", 1, "piece", 360, 7, 54, 14, 4],
    ["Sambar", 1, "katori", 100, 3.5, 15.5, 2, 3],
  ]],
  ["Eggs + idli", ["breakfast"], [
    ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
    ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
    ["Idli", 3, "piece", 170, 6, 36, 1, 2],
    ["Sambar", 1, "katori", 100, 3.5, 15.5, 2, 3],
    ["Chutney", 1, "tbsp", 50, 1, 2, 5, 1],
  ]],
  ["Eggs + poha", ["breakfast"], [
    ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
    ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
    ["Poha", 1, "plate", 275, 4.5, 46.5, 8, 3],
  ]],
  ["Grilled chicken plate", ["lunch"], [
    ["Grilled chicken breast", 150, "g", 250, 44, 0, 7, 0],
    ["Sauteed vegetables", 1, "handful", 60, 2, 9, 2, 4],
    ["Garlic bread", 1, "piece", 130, 2.5, 19, 5, 1],
    ["Mashed potatoes", 1, "serving", 140, 1.5, 22, 6, 2],
  ]],
  ["Rajma/dal rice + curd", ["lunch"], [
    ["Rajma or dal rice", 1, "plate", 430, 17, 83, 3, 10],
    ["Curd", 250, "g", 150, 9, 12, 7, 0],
    ["Salad", 1, "serving", 20, 1, 5, 0, 2],
  ]],
  ["Peanut butter toast", ["snack"], [
    ["Toast", 2, "slice", 160, 6, 30, 2, 2],
    ["Peanut butter", 1, "tbsp", 95, 4, 3, 8, 1],
    ["Honey", 1, "tsp", 20, 0, 5, 0, 0],
  ]],
  ["Greek yogurt + fruit", ["snack"], [
    ["High-protein Greek yogurt", 150, "g", 110, 14, 8, 2.5, 0],
    ["Fruit", 1, "serving", 95, 1, 22, 0.5, 3],
  ]],
  ["Roti + paneer dinner", ["dinner"], [
    ["Dal", 1, "katori", 130, 7, 18, 3.5, 4],
    ["Roti", 3, "piece", 300, 9, 54, 5, 7],
    ["Paneer sabzi", 1, "katori", 280, 13, 10, 20, 2],
    ["Egg white bhurji", 3, "egg", 70, 11, 1, 3.5, 0],
    ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1],
  ]],
  ["Dal/rajma rice + egg bhurji", ["dinner"], [
    ["Dal or rajma", 1, "katori", 130, 7, 18, 3.5, 4],
    ["Rice", 2, "katori", 390, 8, 80, 1, 1],
    ["Bhurji (2 whole + 2 whites)", 1, "serving", 200, 19, 2, 14.5, 0],
    ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1],
  ]],
  ["Light dinner (rest day)", ["dinner"], [
    ["Dal or rajma", 1, "katori", 130, 7, 18, 3.5, 4],
    ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
    ["Egg white bhurji", 4, "egg", 90, 14, 0, 5, 0],
    ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1],
  ]],
  ["Milk + makhana", ["bedtime"], [
    ["Toned milk", 400, "ml", 240, 13, 19, 12, 0],
    ["Makhana or popcorn", 1, "small bowl", 100, 2, 18, 2, 2],
  ]],
  ["Tummy Section chicken rice", ["lunch", "dinner"], [
    ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
    ["Chicken breast", 110, "g", 190, 34, 0, 5, 0],
    ["Sauces", 1, "serving", 125, 2, 22, 5.5, 0.5],
  ]],
  ["Rice", ["add-on"], [
    ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
  ]],
  ["Dal", ["add-on"], [
    ["Dal", 1, "katori", 130, 7, 18, 3.5, 4],
  ]],
  ["Toned milk", ["add-on"], [
    ["Toned milk", 250, "ml", 150, 8, 12, 8, 0],
  ]],
  ["Roti", ["add-on"], [
    ["Roti", 1, "piece", 100, 3, 18, 1.7, 2.3],
  ]],
  ["Whey", ["add-on"], [
    ["Whey", 1, "scoop", 120, 24, 3, 1.5, 0],
  ]],
]

const item = ([name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g]: Row): Item => ({ name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g })

export const starter = (today: string) => ({
  phase: {
    name: 'Current plan', type: 'custom', start_date: today, end_date: null, series_start: today,
    kcal: 2725, protein_g: 155, carbs_g: 299, fat_g: 101, fibre_g: 35, water_ml: 3000,
  },
  meals: MEALS.map(([name, categories, rows], n) => ({ id: crypto.randomUUID(), name, categories, sort_order: n, items: rows.map(item) })),
})
