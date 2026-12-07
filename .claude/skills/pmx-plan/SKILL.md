---
name: pmx-plan
description: Plan one feature in product/ before any code. Use when a feature has no approved acceptance.json yet (pmx-run calls it), or when asked to plan or spec a feature without building it ("기획", "기능 정의", "수용 기준", "plan this feature"). Interviews the person, writes product/features/<slug>/intent.md and an acceptance.json draft, and records the person's approval in progress.md.
---

# pmx-plan

Owns `product/features/<slug>/`. Rules: `product/AGENTS.md`; policy: `product/PRODUCT.md`. Write in `docsLanguage` from `workflow.config.json` (field names in `acceptance.json` stay English).

1. Read `product/PRODUCT.md` and existing features. If the feature needs policy that is not there, propose the policy change first and stop until it is approved.
2. Interview: who uses it, the main flow, what must never happen, what is out of scope. Ask only what you cannot find.
3. Write `intent.md`: what, why, out of scope, open questions. Pick a short slug (`[a-z0-9-]`).
4. Write `acceptance.json` with 3 to 10 items for a feature, or 1 to 10 for a bug (`"kind": "bug"`, the reproduction first). Keep each `verify` narrow: this feature's own tests or files, not the whole suite and not repeated runs. verify runs every item of every feature on every run, and the checks already run the suites, so a wide item repeats them forever and fails on unrelated flaky tests. Each item: `id`, `description`, `steps`, and `verify` (a command whose exit code decides it). Every new item must fail before the fix: verify's red check runs each one at the commit that added it, so an item that already passes there ("the existing tests still pass") fails the run; the checks already cover that. Criteria only: no `passes` or other result fields. Format: `product/README.md`.
5. Show both and ask for approval. Change them until the person approves. Approval of intent and criteria is one approval point (pmx-run 0).
6. Append to `progress.md`: `- <date> approved: intent and acceptance (<n> items) by <person>`.
7. Do not write tests or code here. Inside pmx-run, return to it: it commits the failing tests next. Planning only: stop and report the files.
