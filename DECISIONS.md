# Decisions

Where the build differs from `SPEC.md`, or the spec left a choice open.

- **All reads and writes go through Postgres functions**, not direct table calls. One round trip per screen, and saves with several rows can't half-finish.
- **Phases have no gaps.** The active phase is the latest one that has started. The end date is a plan, not a cut-off, so the app never loses its targets. Changing targets adds a new row from today, so earlier days keep theirs.
- **Saved meals can have several times of day**, so chicken rice shows for lunch and dinner.
- **Starter data is added on first sign-in**, not by a separate script.
- **"Last 7 days" ends yesterday**, because today is still being eaten.
- **The strength arrow follows the monthly comparison** when there is one, otherwise the weekly one. Months are rolling 28-day periods and weeks rolling 7-day periods.
- **A reminder is sent within 30 minutes of its time or not at all**, so an outage doesn't cause a late message.
- **The weekly review is rejected if it contains a number that isn't in the facts.** After one retry, a plain template is used.
- **A gym set with reps but no weight** uses last time's weight.
- **The chat conversation stays on the device** and clears each day.
