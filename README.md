# Tracker

Personal calorie and workout tracker for iPhone and Mac. React + Supabase + Vercel. `SPEC.md` says what it does, `DECISIONS.md` says where the build differs.

## Try it first (no accounts needed)

Needs Node 22 or later.

```sh
npm install
npm run demo
```

Open http://localhost:5173 and sign in with any email and password. The database is temporary and AI answers are canned.

## Go live

### 1. Supabase

1. Create a project at supabase.com. Note the project ref (in the project's web address).
2. Go to Authentication and turn **off** public sign-ups. Then add your own user under Users, with "auto confirm" on.
3. In this folder:

```sh
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

### 2. Functions and AI key

Get an AI key from your provider (console.anthropic.com by default) and set a monthly spend limit there. Copy `supabase/.env.example` to `supabase/.env` and fill it in, then:

```sh
npx supabase secrets set --env-file supabase/.env
npx supabase functions deploy
```

The keys for reminders are made by the server itself.

### 3. Nightly reminder

Put your project ref into `supabase/cron.sql` and run it in the Supabase SQL editor.

### 4. Vercel

1. Push this folder to a private GitHub repo and import it in Vercel. It detects Vite by itself.
2. Copy `.env.example` to `.env.production`, fill in the project URL and publishable key from Supabase's API settings, and commit it.
3. Deploy.

### 5. Your devices

- **iPhone:** open the address in Safari, tap Share, then Add to Home Screen. Open Tracker from the Home Screen, sign in, then Settings > Nightly reminder > Allow on this device > Send test reminder.
- **Mac:** open it in Safari and choose File > Add to Dock, or in Chrome choose Install.

Shortcuts on the Mac: `N` logs food, `/` opens chat.

## Changing the AI

- **Another model:** change `AI_MODEL_FAST` or `AI_MODEL_CHAT` in `supabase/.env` and run `npx supabase secrets set --env-file supabase/.env`.
- **Another provider:** add one file in `supabase/functions/_shared/providers/` that follows the `AIProvider` interface, add it to the list in `ai.ts`, then redeploy the functions.
- **Compare first:** `npm run eval:food` runs your usual meals through the configured model and prints how far it is from your own figures. It uses your AI key.

## Tests

```sh
npm test          # calculations, database, access rules, AI handling
npx playwright install chromium && npm run test:e2e   # main flows in a phone-sized browser
```

## If something breaks

- **"Backend unavailable":** Supabase pauses free projects after about a week with little use. Open the dashboard and resume it.
- **"AI is not set up yet":** `AI_API_KEY` is missing from the function secrets.
- **No reminder:** use "Send test reminder" in Settings. If that works, check the `nightly-reminder` job under Integrations > Cron in Supabase.
