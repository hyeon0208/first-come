# Product Instructions

- `PRODUCT.md` is the source of product policy. Do not repeat policy in code, TASKS.md or other rules; point to it.
- Each feature lives in `features/<slug>/`: `intent.md` (what and why), `acceptance.json` (criteria only: 3 to 10 items for a feature, 1 to 10 for a bug with the reproduction first), `progress.md` (log and approvals).
- A person approves intent and acceptance criteria before tests or code are written. Use the `pmx-plan` skill.
- Write a criterion so a command can decide it (`verify`). If only a person can judge it, say so in the item.
