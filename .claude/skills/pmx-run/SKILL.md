---
name: pmx-run
description: Take one task in this project from request to landed change. Use when asked to build a feature, fix a bug or refactor here ("기능 구현", "버그 고쳐", "리팩터링", "이 작업 진행해", a TASKS.md item). Picks the procedure for the task type, runs the stage skills (design-sync, be-feat, fe-feat, infra-check), gets an independent judge verdict, and lands the change per workflow.config.json.
---

# pmx-run

Machines decide when work is done: `scripts/verify` (verdict), `scripts/audit-run` (cheat check) and the `judge` agent (independent rerun). You never declare VERIFIED yourself and never loosen a check, criterion or config to get there.

## 0. Read the setup

- `workflow.config.json`: `branchStrategy` (main | gitflow), `mainAutoCommit`, `mainLanding` (local | pr), `autoPush`, `stack`, `design`, `maxIterations`, `maxSameFailure`, `selfCorrect`. Meanings: `docs/configuration.md`.
- Task type: feature, bug or refactor. Take it from the request; if it is not clear, ask once.
- Approval points (ask a person, record each one in progress.md, see 8):

  | When | Needs a person |
  |---|---|
  | intent and acceptance criteria | always |
  | plan of a large change | yes |
  | design (feature work only) | yes |
  | a hard-to-reverse decision: data model or migration, payments or auth, an outside API contract, a new library or cost | yes, each one, before you build on it |
  | pushing the feature branch and opening its pull request | with `mainLanding: pr`, only when `autoPush` is false (then `scripts/land --open-pr` after approval); gitflow always pushes without asking |
  | landing on main | with `mainLanding: pr` or gitflow: the PR merge, always; otherwise when `mainAutoCommit` is false (`scripts/land --to-main`) |
  | deploy, data deletion, outside messages | always (the guard blocks deploy commands) |
  | removing tests or changing/removing an approved acceptance item | always (verify fails until a person approves in review) |

## 1. Branch and task

- Never work on `main` or `dev`. From the base (`main`, or `dev` with gitflow): `git switch -c feat/<task-number>-<name>`.
- Branch from the base itself, never from another feature branch: a stacked pull request merged out of order drops the change above it. If a failure outside your task blocks your pull request's CI, fix it as a separate task on this same branch (see 7).
- Move the task to `## In Progress` in `TASKS.md` with `-> feature: <slug>` and `-> commit: <message>`. While it is there the Stop hook runs verify before you can stop.

## 2. Procedure by type

**Feature**
1. Design gate: if the change touches a screen and `design` is not `none`, run the `design-sync` skill and get the design approved.
2. If `product/features/<slug>/acceptance.json` is not there or not approved, run the `pmx-plan` skill (it gets intent and criteria approved and records it in progress.md). Then write tests that fail now against the approved criteria. Commit both: `test: <feature> acceptance criteria`. This red commit must come before any implementation (verify checks it).
3. `be-feat` for backend changes, then `fe-feat` for screens, `infra-check` if `infra/` changes. Each stage passes its own check before the next starts.

**Bug**
1. Add a reproduction item: to the feature's existing `acceptance.json`, or a new `product/features/<bug-slug>/acceptance.json` with `"kind": "bug"` (1 item is allowed). Its test must fail now. Commit it first (red).
2. Fix, with the stage skill for the area.

**Refactor**
- No new acceptance items. Existing tests and acceptance items must pass unchanged, and the test count must not drop (verify fails if it does). Do not edit tests to make them pass.

## 3. Loop until VERIFIED

- Run `scripts/verify` (add `--root <path>` for another project folder). Fix what it reports and run it again.
- Write one progress.md line per iteration (format in the `verify` skill).
- verify records each failure in the mistake log by itself and prints `mistake m-… recorded`. After you fix it, add why it happened: `scripts/mistakes note <id> --cause "<one line>"`.
- If verify prints `STOP same-failure limit`, or the Stop hook stops blocking after `maxIterations`: stop. Add to progress.md what you assumed (premises) and what you tried, then ask a person. Do not change the check, the criteria or the config to get past it. Do not run pmx-correct on a STOP.
- INCONCLUSIVE: run `scripts/doctor` and report its output. Do not install or reconfigure tools unless asked.

## 4. Finish the change

1. With VERIFIED: move the task to `## Completed` in `TASKS.md`.
2. Docs: if behavior a user or contributor sees changed, update `README.md`, `README.ko.md`, `README.zh.md` (and `docs/how-it-works*.md` when it describes the change) together. `npm run check:docs` checks they stay in step.
3. Stage exactly the files of this change (`git add <files>`) and commit with the task's commit message (`git commit`, not `scripts/land`: land may move main before the judge runs). A correction a person already applied (section "When a person corrects you") is not part of this commit.

## 5. Independent verdict

- Call the Agent tool with `subagent_type: judge` and pass: the repository path, the commit SHA, and the base ref (`main`, or `dev` with gitflow). Do not pass your own conclusions or evidence.
- NOT VERIFIED: record each failing signature the judge reports, `scripts/mistakes add --origin judge --class "<signature>" --task <root>#<task id> --root <root>` (the task is already Completed, so name it; a failure verify already recorded for the task is not added twice). Then move the task back to In Progress, fix, and repeat from 3. A judge failure you cannot reproduce is still a failure until you find why.
- Changed protected paths in the judge's report go into the PR or report as "needs human review".

## 6. Self-correct

- If `.claude/skills/pmx-correct/SKILL.md` exists, run that skill now (it writes `self-correct: nothing due` when there is nothing to do). Otherwise add `- <date> self-correct: skipped (pmx-correct not installed)` to progress.md.
- Commit the progress.md lines this section wrote: with the `chore(correct): …` commit when there is one, otherwise `git commit -m "chore: <feature> progress" <progress.md>`. `scripts/land` refuses a dirty tree.
- If it made a `chore(correct): …` commit, call the judge again on the new HEAD (as in 5) before landing.

## 7. Land

- `scripts/land` (it reruns verify and audit-run and refuses if either fails, or if anything is unstaged). With everything committed it needs no message and lands HEAD.
  - main, `mainAutoCommit: true`: main fast-forwards to your branch (pushed when `autoPush` is true).
  - main, `mainAutoCommit: false`: main is unchanged. Ask the person to approve; on approval run `scripts/land --to-main`.
  - main, `mainLanding: pr`: with `autoPush` your branch is pushed and a PR to `main` is opened with the acceptance results; without it, ask the person to approve, then run `scripts/land --open-pr`. A person merges; `--to-main` is refused.
  - gitflow: your branch is pushed and a PR to `dev` is opened with the acceptance results. A person merges.
- A pull request is done when its CI passes, not when it opens. Wait: `gh pr checks <url> --watch` (add `--required` when the repository has required checks). Right after the pull request opens, gh may say "no checks reported" and exit non-zero: wait a little and run it again; that is not a failure.
  - Passed: ask the person to merge (that is the landing approval).
  - Failed: read the failing log (`gh run view <run-id> --log-failed`) and find the cause before you change anything. Caused by this task: move it back to In Progress and repeat from 3, then land again (the same pull request updates). Outside this task (an existing flaky test, for example): propose a separate bug task to the person, with the cause you measured. On approval, move the current task to Completed, put the new one In Progress with its own `product/features/<bug-slug>/` and red commit on this same branch, and go from 2. Its criteria approval is one more approval.
  - A check that failed and then passed on a rerun has not passed. Do not rerun jobs to get a green result.
- Never run `git merge`, `gh pr merge`, a push to main/dev, or `--no-verify`. The guard blocks them; do not look for another way.

## When a person corrects you

- Fix the code now, then record the correction in their words: `scripts/mistakes add --source user --rule "<what they said>" --scope task|rule|candidate|style --root <root>`. `task`: only for this task. `rule`: to keep from now on. `candidate`: might be a rule. `style`: a code style point.
- `rule`: run pmx-correct now to prepare the patch and proof in `.pmaster/corrections/<id>/`; it is applied and committed in section 6, after the feature commit.
- `candidate` or `style`: ask once in the report, "규칙으로 만들까요?" or "레퍼런스 코드에 반영(수정 또는 추가)할까요?". On approval change `docs/reference-code` (and prepare a lint patch when lint can enforce it).

## 8. Report

- progress.md: one line per human approval, `- <date> approval: <what was approved>`, so the count can be checked (`mainLanding: pr` or gitflow: intent + PR merge = 2, whatever `mainAutoCommit` says; otherwise main with auto-commit off: intent + landing = 2, on: intent = 1; one more for the design of a screen feature; one more for each hard-to-reverse decision; with `mainLanding: pr`, one more for the push and pull request when `autoPush` is false; one more for the criteria of each separate task a CI failure needed).
- Final message: what changed and where, verify verdict and evidence path, judge verdict, how it landed (commit, main, or PR URL), what you could not check, remaining risks, and self-correct: what was resolved, and any patch waiting for `! git apply` with its command.
