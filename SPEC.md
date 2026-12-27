# Personal Calorie and Workout Tracker: Build Spec

Instructions for Claude Code. One user, private, used daily on an iPhone and a Mac.

## 0. How to work with this document

- Build milestone by milestone (section 13). At the end of each one, run the tests, check its acceptance list, and stop for my review.
- Anything in "Not in version 1" stays out. If a feature isn't described here, ask before adding it.
- When a choice isn't covered, pick the simpler option and note it in `DECISIONS.md`.
- Check current official docs for library, Supabase, web push and AI model details. Don't rely on memory for version-specific behaviour.

## 1. What the app must do well

1. **Log a repeat meal in under 10 seconds.** Most of my meals repeat, with small changes.
2. **Log a gym top set in under 5 seconds**, with last time's numbers visible.
3. **Tell me where I stand in 3 seconds**: calories, macros, fibre and water left today.
4. **Keep me accountable** with an honest calendar, a blunt weekly review and one nightly reminder.

I stop tracking when logging takes too long, when I forget, or when my schedule gets busy. When two designs compete, choose the one with fewer taps.

### Not in version 1

Photo or barcode logging, CSV export, scores, points, streaks, badges, social features, Apple Health or Watch sync, offline mode, micronutrients other than fibre, multiple users, meal planning, dark mode.

## 2. Product rules

These apply everywhere and override convenience.

1. **A day runs from 5:00 am to 4:59 am** in my timezone. Food at 1:30 am on Tuesday belongs to Monday. The cutoff is a setting.
2. **AI never saves anything by itself.** It proposes, I edit if needed, I confirm, then it is saved.
3. **Food and exercise calories never mix.** Calories burned are shown only with the activity. They never change the food budget or calories left, and there is no "net calories" anywhere.
4. **An empty day is shown as empty.** No red marks, no guilt text, no guess about what I missed.
5. **The routine isn't tied to weekdays.** The app knows my routine in general; I choose what I did on the day. It never says I missed "leg day".
6. **No overall score.** Show insights and plain numbers.
7. **History doesn't change by itself.** Log entries store their own copy of nutrition values, so editing a saved meal never alters past days. Past days are judged against the phase active on that day.

## 3. Tech stack

| Part | Choice |
|---|---|
| Frontend | React, TypeScript, Vite, installable as a PWA |
| Styling | Tailwind CSS with the tokens in section 11 |
| Server state | TanStack Query, refetching on window focus so both devices stay in step |
| Backend | Supabase: Postgres, Auth, Edge Functions, Cron |
| Validation | Zod, on both client and server |
| Hosting | Vercel for the frontend |
| Tests | Vitest for logic, Playwright for the main flows |

No Redux, no component library beyond small accessible primitives, no separate backend server.

**Platform constraints**

- iPhone push works only when the app has been added to the Home Screen, and permission must be requested from a tap (iOS 16.4 or later). Build a short "Add to Home Screen, then enable reminders" step in Settings.
- The Home Screen app keeps its storage separate from Safari. A magic link would sign me in to the wrong place, so use email and password.
- Supabase pauses Free projects with little activity over a week. Daily use should avoid this, but if the backend can't be reached, show "Backend unavailable, check Supabase", not a blank screen.

## 4. Data model

All tables have `id uuid`, `user_id uuid` and `created_at timestamptz`. Turn on Row Level Security for every table, allowing access only where `user_id = auth.uid()`. Clients generate the `id`, so a retried save can't create a duplicate.

| Table | Fields |
|---|---|
| `settings` | timezone (default Asia/Kolkata), day_cutoff_hour (5), reminder_enabled, reminder_time (00:00), height_cm, birth_date, sex, activity_level, water_quick_ml (250 and 500) |
| `phases` | name, type (cut, build, maintain, custom), start_date, end_date (nullable), kcal, protein_g, carbs_g, fat_g, fibre_g, water_ml |
| `saved_meals` | name, category (breakfast, lunch, snack, dinner, bedtime, add-on), sort_order, last_used_at, use_count, archived |
| `saved_meal_items` | saved_meal_id, name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g, sort_order |
| `food_logs` | logical_date, logged_at, title, source (saved, ai, manual, chat), saved_meal_id (nullable) |
| `food_log_items` | food_log_id, plus the same nutrition fields as `saved_meal_items` |
| `water_logs` | logical_date, ml |
| `weigh_ins` | logical_date, weight_kg, waist_cm (nullable) |
| `routines` | name, start_date, end_date (nullable), active |
| `routine_sessions` | routine_id, name (for example Push), sort_order |
| `exercises` | name, muscle_group, archived |
| `routine_session_exercises` | session_id, exercise_id, sort_order |
| `workouts` | logical_date, kind (gym, cardio, sport), title, routine_session_id (nullable), duration_min, distance_km, kcal_burned, notes |
| `top_sets` | workout_id, exercise_id, weight_kg, reps |
| `weekly_reviews` | week_start, facts jsonb, text |
| `push_subscriptions` | endpoint, keys, device_label |
| `ai_calls` | feature, provider, model, input_tokens, output_tokens, ok |

Notes:

- An item's nutrition values are for the whole line at its `qty`. When the quantity changes, scale by `new_qty / qty`.
- `logical_date` = local time minus the cutoff hours, as a date. Write one shared, tested function for it. Fix it at save time, so changing the cutoff later doesn't move old entries.
- Only one phase can be active on a date, and only one routine can be active.
- Saving a food log with its items, or a workout with its top sets, must be a single transaction (a Postgres function).
- Deleting an entry shows a 5-second Undo.

## 5. Screens

Three tabs: **Today, Train, Progress**. Chat and Settings are icons in the header. On the Mac, use the same screens in a centred layout of up to two columns, with `N` for log food and `/` for chat.

### 5.1 Today

Top to bottom, visible without scrolling on an iPhone:

1. Date, with an arrow to the previous day and a small phase label ("Cut, week 3").
2. **Calories left** as the main number inside a ring, with "1,540 of 2,725 eaten" below. If over, show "120 over" in a neutral colour.
3. Three slim bars for protein, carbs and fat, each showing grams left.
4. Fibre and water on one row. Water has two quick-add buttons (250 ml and 500 ml).
5. A large **Log food** button.

Below that: today's food entries (tap to edit), then today's workout if there is one, with calories burned shown there only.

**Catch-up:** if yesterday has no food logged, show one quiet line: "Yesterday is empty. Fill it in?" It opens the food sheet set to yesterday, and can be dismissed for the day.

### 5.2 Log food sheet

One sheet, with a date label at the top (today or yesterday; other dates through the Today screen).

- **Text box, focused:** "What did you eat?"
- **Saved meals below it**, sorted by the time of day I usually eat them, then by how recently I used them. Typing also filters this list, so typing "poha" shows the saved meal before any AI call.
- **One tap on a saved meal logs it** as saved, with Undo.
- **The edit icon on a saved meal** opens the variation editor.

**Variation editor** (also used to confirm AI estimates)

- Each item is a row: name, quantity stepper, unit, kcal, protein.
- Change a quantity, remove an item, add an item (from add-ons, recent items, or by typing), or swap an item for another.
- Totals update live.
- Buttons: **Log** (main), and "Save as new meal" or "Update saved meal". The default is to log this once and leave the saved meal alone.

**Typed food with AI**

1. I type "2 rotis, dal, bowl of curd" and tap Estimate.
2. The app shows an item list in the variation editor, with the assumptions made ("1 katori dal = 150 g").
3. I adjust and tap Log. Nothing is saved before that.
4. If AI fails or takes over 15 seconds, keep my text and offer "Try again" or "Enter manually".

### 5.3 Train

- **Start of the screen:** buttons for each session in the active routine, plus "Cardio" and "Sport".
- **Gym:** choosing a session opens its exercise list. Each row shows the exercise, last top set with date ("60 kg × 8, 21 Dec") and two inputs, weight and reps, pre-filled as placeholders. A row left blank isn't saved. I can add an exercise or skip any. Rows autosave to a local draft, so closing the app mid-workout loses nothing. "Finish" saves the workout.
- **Weight entry:** steppers of 2.5 kg, with free typing allowed. Bodyweight exercises allow 0 kg plus reps.
- **Cardio and sport:** a text box ("football 60 min, hard" or "ran 5 km in 28 min"). AI proposes type, duration, distance if given, and calories burned, using my latest weight. I confirm or correct it. If I state the calories myself, use my number.
- **Routine editor:** create a routine with a date range, add sessions, add and reorder exercises. "Duplicate routine" makes next month's version. No weekdays anywhere.

### 5.4 Progress

Each block must be readable at a glance: one headline, one small visual, with detail on tap.

1. **This week's review** (section 7).
2. **Consistency calendar:** the current month, swipe for earlier ones. Each day has one dot for food and one for a workout. An empty day is empty. Tap a day to open it.
3. **Food averages:** last 7 days against target for calories, protein, carbs, fat and fibre, with "based on 5 of 7 days".
4. **Weight:** a trend line and one sentence, such as "Down 0.6 kg in 3 weeks. On track for this cut."
5. **Strength:** one line per exercise trained recently, with up, flat or down against last week and last month: "Bench press: 62.5 kg × 8, up 2.5 kg from last month". Tap for the list of past top sets.

### 5.5 Settings

Phases, body details, reminder on or off and time, day cutoff, saved meals, exercises, AI usage this month (calls and tokens), sign out.

## 6. Phases (changing goals)

- A phase has a name, type, start date, optional end date and its own targets. It can be changed at any time from Settings or by tapping the phase label.
- **New phase flow:** choose cut, build, maintain or custom; review the suggested targets; edit; start. Starting one ends the current phase the day before.
- **Suggested calories:** Mifflin-St Jeor BMR × activity factor (1.2 to 1.9) = maintenance. Cut: −15%. Build: +8%. Maintain: no change.
- **Suggested protein:** 2.0 g per kg of body weight (2.2 in a cut). Fat: 25 to 30% of calories. Carbs: the rest. Fibre: 14 g per 1,000 kcal. Water: 35 ml per kg.
- Label these as estimates. All are editable.
- **After 3 weeks with enough data**, if weight isn't moving as the phase intends, suggest one change of 100 to 150 kcal with the reason. Never apply it automatically.
- Never suggest a target below BMR. If I type one, show a one-line warning and let me decide.

| Phase | "On track" weight change per week |
|---|---|
| Cut | −0.25% to −0.75% of body weight |
| Build | +0.1% to +0.35% |
| Maintain | within ±0.2% |
| Custom | no judgement, just show the change |

## 7. Insights and weekly review

**Code calculates, AI only writes.** Every number comes from SQL or TypeScript. AI receives those facts and turns them into text. It must never calculate or add a number.

Calculation rules:

- **Logged day:** at least one food entry. **Complete day:** logged calories are at least 60% of that day's target. Averages use complete days only, and always say how many days they cover.
- **Weight trend:** I weigh in once or twice a week, so use the average of the last 3 weigh-ins against the 3 before, not a 7-day average. With fewer than 6 weigh-ins, show the points and say "not enough data yet".
- **Strength direction:** compare estimated 1-rep max, `weight × (1 + reps / 30)`, for the best top set in each period. Up is above +1%, down is below −1%, otherwise flat. For bodyweight sets at 0 kg, compare reps. Never show the 1-rep max itself; show the real weight and reps.
- **Stalled:** no improvement over the last 4 sessions of an exercise.

**Weekly review**

- Covers Monday to Sunday. Created the first time I open the app on or after Monday 5 am, then stored.
- Tone: **blunt and direct**, about behaviour, never about my body or character. No praise padding, no exclamation marks.
- Format: at most 60 words. What went well (one line, only if true), what slipped (one or two lines), one fix for this week.
- Example: "Protein hit on 3 of 6 logged days. The misses were all rajma-rice lunches. Bench is flat for 3 weeks. Fix: add a scoop of whey on rajma days."
- With fewer than 3 complete days: "Only 2 days logged. Nothing useful to say about your diet. Log 5 this week."
- If AI fails, build the text from a template using the same facts.

## 8. Chatbot

A small chat panel that answers questions using my data: "Why has my weight stalled?", "What can I eat to hit protein tonight?", "How has my squat moved this month?"

**Tools the model gets**

- Read only: `get_day`, `get_range_summary`, `get_weight_trend`, `get_exercise_history`, `list_saved_meals`, `get_active_phase`
- `propose_food_log`, `propose_workout_log`, `propose_water_log`, `propose_weigh_in`: these return a proposal and **save nothing**

A proposal appears as a card in the chat with Edit, Log and Cancel. Tapping Log uses the same save path as the rest of the app. The model has no tool that writes data.

**Behaviour**

- Short answers, usually under 80 words, with the numbers and dates used.
- If the data isn't there, say so. Never guess my history.
- When suggesting food, prefer my saved meals.
- For injuries, symptoms, medicines or medical questions, say it can't assess that and point to a doctor.
- The conversation clears after each logical day. No long-term chat memory.

## 9. AI layer (any provider)

```ts
interface AIProvider {
  structured<T>(req: { system: string; input: string; schema: ZodSchema<T> }): Promise<T>;
  chat(req: { system: string; messages: ChatMessage[]; tools: ToolDef[] }): Promise<ChatResult>;
}
```

- All feature code uses this interface. Provider-specific code lives only in `providers/<name>.ts`. Build one adapter first; adding another must not touch feature code.
- Set through server secrets: `AI_PROVIDER`, `AI_MODEL_FAST` (food and activity parsing), `AI_MODEL_CHAT` (chat and review), `AI_API_KEY`.
- **Default provider: Anthropic**, with a small, fast model for parsing. Check current model names in the official docs.
- Keys stay in Supabase Edge Functions. Never in the browser or the repo.
- Validate every response with Zod. Retry once if invalid, then show the manual option.
- Limit: 100 AI calls per day, enforced on the server. I'll also set a monthly spend cap in the provider's console.
- Reject implausible food estimates: negative values, or calories more than 20% away from `4P + 4C + 9F` for items over 50 kcal.

**Food parsing prompt must cover:** Indian home, mess and restaurant food; household units (katori, roti, plate, scoop, tbsp); cooking oil included; stated assumptions; no false precision (round to 5 kcal); quantities I give are kept exactly.

**Model comparison:** `npm run eval:food` runs the meals in section 12 as plain text through the configured model and prints calorie and protein error, time and cost for each. Use it before switching models. My figures are estimates too, so it shows agreement, not truth.

## 10. Nightly reminder

- One push notification every night at **12:00 am** by default. Time (5-minute steps) and on or off are in Settings.
- At midnight the logical day is still the one that started at 5 am, so the reminder is about that day.
- The text reflects the day: "No food logged today. 2 minutes to fix it.", "Dinner missing? You're at 1,900 of 2,725 kcal.", or "All logged. Protein 158 g."
- Supabase Cron calls the `send-reminder` function every 5 minutes. It sends if the reminder time has passed and nothing was sent for this logical day. Record the send so it can't repeat.
- Remove subscriptions the push service reports as gone. Send to the iPhone and, if enabled, the Mac.
- Protect the function with a secret header.
- Settings has a "Send test reminder" button.
- Tapping the notification opens Today.

## 11. Design

Light, simple and calm, with a few well-made visuals. Numbers are the main visual element.

- **Colours:** background `#FAFAF8`, cards `#FFFFFF`, text `#1C1C1A`, secondary text `#6B6B66`, lines `#E8E8E3`, main accent green `#2F7D5B`. Macros: protein `#3E6FB0`, carbs `#C58A2B`, fat `#B4637A`. Water `#4A9BB5`.
- **Type:** system font. Calories left at about 56 px, with tabular figures. No more than 4 text sizes per screen.
- **Layout:** 8 px spacing grid, 16 px card corners, hairline borders, no heavy shadows, no gradients.
- **Visuals:** draw the ring, bars, calendar and sparklines as small SVG components. Animate changes for about 300 ms, and respect reduced-motion settings.
- **Touch:** targets at least 44 px, main actions within thumb reach, number keypad for numeric inputs, inputs at 16 px or more so iOS doesn't zoom. Respect iPhone safe areas.
- **Never use colour alone** to carry meaning, and keep text contrast at WCAG AA.
- **Empty states:** one plain sentence and one action.
- Loading uses skeletons, and logging updates the screen immediately, rolling back with a message if the save fails.

## 12. Starter data

Seed this once through a script. Meal totals are from my own diet plan. The split per item and all fibre values are estimates, to be corrected in the app.

**First phase:** "Current plan", type custom, 2,725 kcal, protein 155 g, carbs 299 g, fat 101 g, fibre 35 g, water 3,000 ml. Fibre and water are placeholders for me to confirm.

Item format: `[name, qty, unit, kcal, protein, carbs, fat, fibre]`

```json
{
  "meals": [
    {"name": "Eggs + oats", "category": "breakfast", "total": [735, 40, 88, 25], "items": [
      ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
      ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
      ["Oats", 50, "g", 195, 6, 34, 3, 5],
      ["Toned milk", 250, "ml", 150, 8, 12, 8, 0],
      ["Banana", 1, "piece", 110, 1, 28, 0.5, 3],
      ["Raisins", 1, "tbsp", 40, 0, 10, 0, 0.5],
      ["Cashews/almonds", 6, "piece", 45, 1.5, 2.5, 3.5, 0.5]]},
    {"name": "Eggs + masala dosa", "category": "breakfast", "total": [655, 34, 71, 26], "items": [
      ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
      ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
      ["Masala dosa", 1, "piece", 360, 7, 54, 14, 4],
      ["Sambar", 1, "katori", 100, 3.5, 15.5, 2, 3]]},
    {"name": "Eggs + idli", "category": "breakfast", "total": [515, 34, 55, 18], "items": [
      ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
      ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
      ["Idli", 3, "piece", 170, 6, 36, 1, 2],
      ["Sambar", 1, "katori", 100, 3.5, 15.5, 2, 3],
      ["Chutney", 1, "tbsp", 50, 1, 2, 5, 1]]},
    {"name": "Eggs + poha", "category": "breakfast", "total": [470, 28, 48, 18], "items": [
      ["Whole egg", 2, "egg", 145, 12.5, 1, 10, 0],
      ["Egg white", 3, "egg", 50, 11, 0.5, 0, 0],
      ["Poha", 1, "plate", 275, 4.5, 46.5, 8, 3]]},
    {"name": "Grilled chicken plate", "category": "lunch", "total": [580, 50, 50, 20], "items": [
      ["Grilled chicken breast", 150, "g", 250, 44, 0, 7, 0],
      ["Sauteed vegetables", 1, "handful", 60, 2, 9, 2, 4],
      ["Garlic bread", 1, "piece", 130, 2.5, 19, 5, 1],
      ["Mashed potatoes", 1, "serving", 140, 1.5, 22, 6, 2]]},
    {"name": "Rajma/dal rice + curd", "category": "lunch", "total": [600, 27, 100, 10], "items": [
      ["Rajma or dal rice", 1, "plate", 430, 17, 83, 3, 10],
      ["Curd", 250, "g", 150, 9, 12, 7, 0],
      ["Salad", 1, "serving", 20, 1, 5, 0, 2]]},
    {"name": "Peanut butter toast", "category": "snack", "total": [275, 10, 38, 10], "items": [
      ["Toast", 2, "slice", 160, 6, 30, 2, 2],
      ["Peanut butter", 1, "tbsp", 95, 4, 3, 8, 1],
      ["Honey", 1, "tsp", 20, 0, 5, 0, 0]]},
    {"name": "Greek yogurt + fruit", "category": "snack", "total": [205, 15, 30, 3], "items": [
      ["High-protein Greek yogurt", 150, "g", 110, 14, 8, 2.5, 0],
      ["Fruit", 1, "serving", 95, 1, 22, 0.5, 3]]},
    {"name": "Roti + paneer dinner", "category": "dinner", "total": [795, 40, 86, 32], "items": [
      ["Dal", 1, "katori", 130, 7, 18, 3.5, 4],
      ["Roti", 3, "piece", 300, 9, 54, 5, 7],
      ["Paneer sabzi", 1, "katori", 280, 13, 10, 20, 2],
      ["Egg white bhurji", 3, "egg", 70, 11, 1, 3.5, 0],
      ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1]]},
    {"name": "Dal/rajma rice + egg bhurji", "category": "dinner", "total": [735, 34, 103, 19], "items": [
      ["Dal or rajma", 1, "katori", 130, 7, 18, 3.5, 4],
      ["Rice", 2, "katori", 390, 8, 80, 1, 1],
      ["Bhurji (2 whole + 2 whites)", 1, "serving", 200, 19, 2, 14.5, 0],
      ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1]]},
    {"name": "Light dinner (rest day)", "category": "dinner", "total": [430, 25, 61, 9], "items": [
      ["Dal or rajma", 1, "katori", 130, 7, 18, 3.5, 4],
      ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
      ["Egg white bhurji", 4, "egg", 90, 14, 0, 5, 0],
      ["Lemon salad", 1, "serving", 15, 0, 3, 0, 1]]},
    {"name": "Milk + makhana", "category": "bedtime", "total": [340, 15, 37, 14], "items": [
      ["Toned milk", 400, "ml", 240, 13, 19, 12, 0],
      ["Makhana or popcorn", 1, "small bowl", 100, 2, 18, 2, 2]]},
    {"name": "Tummy Section chicken rice", "category": "lunch", "total": [510, 40, 62, 11], "items": [
      ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
      ["Chicken breast", 110, "g", 190, 34, 0, 5, 0],
      ["Sauces", 1, "serving", 125, 2, 22, 5.5, 0.5]]}
  ],
  "addons": [
    ["Rice", 1, "katori", 195, 4, 40, 0.5, 0.5],
    ["Dal", 1, "katori", 130, 7, 18, 3.5, 4],
    ["Toned milk", 250, "ml", 150, 8, 12, 8, 0],
    ["Roti", 1, "piece", 100, 3, 18, 1.7, 2.3],
    ["Whey", 1, "scoop", 120, 24, 3, 1.5, 0]
  ]
}
```

Notes for the seed:

- Tummy Section chicken rice should appear for both lunch and dinner.
- Lemon water on waking is logged as 500 ml of water.
- Milk doesn't count towards the water target.
- Creatine and omega-3 aren't tracked.
- No routine is seeded. On first use, Train asks me to create one.

## 13. Milestones

**M1. Foundation.** Project setup, database, Row Level Security, sign-in, installable PWA, deployment.
- [ ] I can sign in on the iPhone Home Screen app and on the Mac
- [ ] Public sign-up is off, and signed-out requests return no data

**M2. Food without AI.** Today, saved meals, variation editor, water, phases, seed data, catch-up.
- [ ] A saved meal is logged in 2 taps from Today
- [ ] Changing 3 rotis to 2 updates the totals and leaves the saved meal unchanged
- [ ] An entry on the Mac appears on the iPhone when I open it
- [ ] Food logged at 4:59 am counts for the previous day, and at 5:00 am for the new day

**M3. Training.** Routine editor, gym logging with last top set, cardio and sport by manual entry.
- [ ] I can log any session on any day
- [ ] Closing the app mid-workout loses nothing
- [ ] Calories burned never change calories left

**M4. AI logging.** Provider layer, food and activity parsing, evaluation script.
- [ ] Nothing is saved before I confirm
- [ ] With AI switched off, everything else still works
- [ ] No API key appears in the browser bundle

**M5. Progress.** Calendar, averages, weight, strength, weekly review.
- [ ] Every figure matches a hand-checked test fixture
- [ ] Incomplete days don't affect averages
- [ ] Changing phase doesn't change how earlier weeks are judged

**M6. Reminder and chat.**
- [ ] The reminder arrives on a locked iPhone at the chosen time, once per day
- [ ] The chatbot can't save anything without my tap on Log
- [ ] The chatbot says so when data is missing

**Tests that must exist:** logical date (including the cutoff boundary), quantity scaling, phase lookup by date, averages with incomplete days, strength direction, weight trend with sparse weigh-ins, reminder sent only once, access rules on every table.

## 14. Defaults I can change later

These weren't discussed in detail. Build them as written.

| Decision | Default |
|---|---|
| Provider | Anthropic |
| Week | Monday to Sunday |
| Sign-in | Email and password, one account created by hand |
| Complete day | 60% of target calories |
| Reminder | Sent every night, even when everything is logged |
| Waist | Optional field on a weigh-in |
| Units | kg, cm, km, ml |

**Later, if I ask:** Apple Health sync (needs a native app or an iPhone Shortcut), dark mode, photo logging.

## 15. What I need to set up

1. A Supabase project and a Vercel account, both linked to the repo.
2. An AI provider API key with a monthly spend cap.
3. My login user, created in the Supabase dashboard, with public sign-up turned off.
4. Web push (VAPID) keys. Claude Code generates these with a script and tells me where to store them.

Write a `README.md` with exact steps for each, and an `.env.example` with every variable name and no real values.
