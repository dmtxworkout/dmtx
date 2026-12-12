# Program reminders (push notifications)

**Status:** planned (phase 4 of the weeks rework, 2026-11-30). Not started.

## Why

Programs are now followed **by progress, without dates**: the member does the days in order whenever they want, and nothing is "missed". The flip side is that nothing pulls them back when they stop. A push reminds them to pick the program up again.

## When to send

Per member following a program (open `program_enrollments` row):

- **Expected pace** = 7 days ÷ the rutinas per week of the week they are in (a week with 4 rutinas → one every ~1.75 days).
- **Idle** = days since their last session of this program (`workout_logs` with a `program_day_id` of this program, since `start_date`; or the start date when none).
- Send when idle > **2 × expected pace**, with a **minimum of 3 days**. Then again at 7 and 14 idle days, and stop (no more until they train again).
- Copy: «Te toca Semana 2 · Día 3 de Fuerza base» (the next day: first not-done rutina day from `start_position`).
- Never more than one a day; respect quiet hours (send in the morning, Ecuador time, like the reports).

## What it needs

- App: `expo-notifications`, permission prompt at a sensible moment (after starting a program), the Expo push token sent to the API, a setting to turn reminders off.
- DB: a `push_tokens` table (user, token, platform, updated) and, per enrollment, the last reminder sent (to space them and stop after the third).
- API: a daily Cron Trigger on the Worker computing the list above and sending through Expo's push service; tokens that come back invalid are dropped.
- Admin (later): a report of reminders sent and how many came back within 48 h.
