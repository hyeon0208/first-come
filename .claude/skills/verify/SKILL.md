---
name: verify
description: Prove a feature works and leave evidence. Use when finishing a task, before saying "done", when TASKS.md has an In Progress item, or when asked to verify, check, or collect evidence for a feature. Runs scripts/verify, drives the running app (API calls, Playwright screenshots) and records progress.
---

# verify

`scripts/verify` decides; this skill only runs it and collects evidence a human can look at. Never write a verdict yourself, and never edit `acceptance.json` results (there are none: results live only in `.pmaster/evidence/`).

## Feature map

- Criteria: `product/features/<feature>/acceptance.json` (3 to 10 items for a feature, 1 to 10 for a bug with the reproduction first: `id`, `description`, `steps`, `verify`).
- Iteration log: `product/features/<feature>/progress.md`.
- Active task: the `In Progress` item in `TASKS.md`; its `-> feature: <slug>` names the feature.
- API: `backend/src/main/kotlin/**/<domain>/api/*Controller.kt`, contract `backend/openapi.json`.
- Screens: `frontend/src/pages/<page>/`; browser checks: `frontend/e2e/<feature>.spec.ts`.
- Another project in this repo (for example `examples/example-domain`): add `--root <path>` to every script below and use paths inside it.

## Order of commits (red before green)

1. Commit the new `acceptance.json` items **and** their tests, which must fail now (`test: <feature> acceptance criteria`).
2. Then commit the implementation.

`scripts/verify` reruns each new item's current `verify` command at the commit that added it and fails if it already passed there. Write `verify` commands with `npm run …`, `npx --no-install …` or `./gradlew …` so they never download tools. For Kotest use the fully qualified spec name with `--tests` (a `*` pattern runs every spec).

## Launch

If `PLAN.md` has a `## Local run` section (a project connected with `pmx-init --adopt`), use its commands instead of the ones below; `scripts/dev-up` does not know that project's database.

```bash
scripts/dev-up            # Postgres (Docker) + backend on :8080
(cd frontend && npm run dev)   # only if a screen is involved; Playwright can start it too
```

## Doctor

`scripts/doctor`. INCONCLUSIVE from verify means the environment is missing something: report the doctor output to the human. Do not install or reconfigure tools yourself unless asked.

## Drive

Make a folder for this run and keep everything there:

```bash
EV=".pmaster/evidence/<feature>/$(date +%Y%m%d-%H%M%S)-drive"; mkdir -p "$EV/api" "$EV/screenshots"
```

- API: call each endpoint from the acceptance steps and save the response with status:
  `curl -s -w '\n%{http_code}\n' -X POST localhost:8080/api/v1/... -H 'content-type: application/json' -d '{...}' > "$EV/api/<step>.json"`
- Screen: write `frontend/e2e/<feature>.spec.ts` that follows the steps and calls
  `page.screenshot({ path: \`${process.env.PMX_EVIDENCE}/screenshots/<step>.png\`, fullPage: true })`, then
  `(cd frontend && PMX_EVIDENCE="$PWD/../$EV" npx --no-install playwright test e2e/<feature>.spec.ts)`.

## Evidence

Run `scripts/verify` (it writes `result.json` and logs to its own run folder). In the report and PR give: verdict line, evidence paths (verify run and drive folder), and a one-line summary per acceptance item.

## Cleanup

`scripts/dev-up --down` (or the stop step in `PLAN.md` `## Local run`), stop any `npm run dev` you started. Keep `.pmaster/evidence/` (gitignored).

## progress.md

After each iteration add one line, newest last:

```
- 2026-12-01 <what changed> → <verdict before> → <verdict after> (human interventions: <n>, <cause or "none">)
```

Count a human intervention whenever a person had to answer, approve, fix the environment, or correct you. The Stop hook adds its own line when it gives up after repeated blocks.
