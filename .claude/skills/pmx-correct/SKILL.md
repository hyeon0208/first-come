---
name: pmx-correct
description: Turn repeated mistakes and rules a person stated into a check or a guidance line, so the agent does not make them again. Runs from pmx-run section 6, or when a person corrects the agent and the correction should stay ("이거 규칙으로", "다음부터 하지 마", "또 같은 실수"). Reads scripts/mistakes due, proves new checks with scripts/prove-check, and leaves protected changes as a patch a person applies.
---

# pmx-correct

`scripts/verify` records each failure in the main checkout's `.pmaster/mistakes.jsonl` (one line per task and failure signature). A person's correction is recorded with `scripts/mistakes add --source user`. This skill acts on what is due and never loosens anything to get there.

## 1. What is due

- `scripts/mistakes due --root <root> --json`. Agent failures are due when the same signature failed in `selfCorrect.threshold` distinct tasks of the root (default 2); user rules (scope `rule`) at once (`userThreshold`, default 1).
- Nothing due: add `- <date> self-correct: nothing due` to progress.md, commit only that file (`chore: <feature> progress`), and stop.
- A line with an empty `cause`: fill it first, `scripts/mistakes note <id> --cause "<one line: why it happened>"`.

## 2. Already enforced, or not

- (b) **Already enforced**: the check that failed names the cause itself (a lint rule, a type error, an architecture rule, a contract test, `reference-versions`). Add one line where the agent reads before working (the root's `AGENTS.md`, create it if missing, or the reference `[CONTEXT]_guidelines.md`) so it is known earlier, then `scripts/mistakes resolve <ids> --status already-enforced --by "<check>"`.
- (a) **Only the symptom was caught** (a failing test somewhere downstream, a broken context load), or a user rule: go to 3.

## 3. Pick the means

In this order, take the first that fits: remove it by structure → lint or type rule → test (an architecture test for structure rules) → script → skill text → document line.

Propose only (`--status proposed`, patch left in the folder, no apply) when it needs a new library, or changes pmaster's shared rules or reference code; then also write `.pmaster/corrections/<id>/upstream.md` with the suggestion for pmaster. Write `upstream.md` too when an applied check would fit every pmaster project (the same rule file exists in the template), and mention it in the report.

## 4. Build and prove

1. Base commit: the merge-base with the base branch (`git merge-base main HEAD`, `dev` with gitflow).
2. In a scratch worktree outside the repository at that commit (`git worktree add --detach <scratch>/wt <base>`), write the check. `git diff` it to `.pmaster/corrections/<id>/check.patch`. Reset, then write a small input that makes the mistake again and `git diff` it to `repro.patch`.
3. `scripts/prove-check --root <root> --check .pmaster/corrections/<id>/check.patch --repro .pmaster/corrections/<id>/repro.patch --run "<the verify check command the rule lives in, e.g. ./gradlew test>"`.
   - PROVEN: go to 5.
   - "propose only" (the base already fails with the check): do not apply. `resolve --status proposed --proposal .pmaster/corrections/<id>` and report it.
   - The repro breaks the run without the check: rewrite the repro and prove again. The check misses the repro: fix the check.
4. Remove the scratch worktree.

## 5. Apply (pmx-run section 6, after the feature commit)

- Unprotected files (a document line, `AGENTS.md`, code outside protected paths): apply directly when `selfCorrect.autoApply` is true; otherwise propose only.
- Protected files (`scripts/`, lint and Konsist rules, `.claude/`, `workflow.*.json`): a person applies `! git apply .pmaster/corrections/<id>/check.patch`. Wait only at a person step that already exists:
  - main with `mainAutoCommit: false`: ask together with the main landing approval. Order: the person applies the patch, you make the `chore(correct)` commit, the judge runs on the new HEAD, then the person approves `scripts/land --to-main` (it reruns verify and audit-run).
  - `mainAutoCommit: true` or gitflow: do not wait. Land the feature, leave the patch `proposed`, and put the apply command in the report. With gitflow, if the person applies it before merging, add the correction commit to the same branch and run `scripts/land` again (same PR).
- After it is applied: add a row to the root `AGENTS.md` Enforced Rules (rule | means | location), commit only those files as `chore(correct): <rule>`, then `scripts/mistakes resolve <ids> --status resolved --by "<check>" --proposal .pmaster/corrections/<id>`.
- A correction commit is judged again (pmx-run section 6).

## Never

- Delete or loosen an existing check, change an acceptance criterion, or change config to make a mistake disappear.
- Edit protected paths in the working tree or `git apply` a protected patch yourself (the guard blocks it).
- Act on a STOP: when verify printed `STOP same-failure limit`, stop and ask a person (pmx-run section 3).
