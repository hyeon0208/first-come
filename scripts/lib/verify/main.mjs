// scripts/verify entry point. Verdict: VERIFIED 0, NOT VERIFIED 1, INCONCLUSIVE 2.
// Any failure makes NOT VERIFIED (fixable problems first); tool problems and flaky passes alone make INCONCLUSIVE.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { changedFiles, git, resolveBase } from "./git.mjs";
import { runCheck, selectChecks } from "./checks.mjs";
import { loadAll } from "./acceptance.mjs";
import { checkRed, newItems, weakenedCriteria } from "./red.mjs";
import { errorLine, signature } from "./signature.mjs";
import { logFile as mistakeLog, recordable, recordVerify, redPhase, taskKey } from "../mistakes.mjs";
import { compareTestCounts } from "./test-count.mjs";
import { checkVerifyFields, inProgress, readTasks } from "./tasks.mjs";
import { runWithRetry, tail } from "./run.mjs";

let args;
try {
  ({ values: args } = parseArgs({
    options: { root: { type: "string" }, all: { type: "boolean", default: false }, feature: { type: "string" }, base: { type: "string" } },
  }));
} catch (e) {
  // Exit 2, not 1: a usage error says nothing about the code.
  console.error(`verify: ${e.message}\nusage: scripts/verify [--root <path>] [--all] [--feature <slug>] [--base <ref>]`);
  process.exit(2);
}

const root = path.resolve(args.root ?? path.join(import.meta.dirname, "..", "..", ".."));
const topRes = git(root, ["rev-parse", "--show-toplevel"]);
if (!existsSync(root) || !topRes.ok) {
  console.error(`verify: ${root} is not inside a git repository.`);
  process.exit(2);
}
const top = topRes.out;
const rootRel = path.relative(top, root).split(path.sep).join("/");
// An unreadable config falls back to defaults here; check:config reports it as its own failure.
let workflowConfig = {};
try {
  if (existsSync(path.join(root, "workflow.config.json"))) workflowConfig = JSON.parse(readFileSync(path.join(root, "workflow.config.json"), "utf8"));
} catch {}
// --base: the caller names the comparison branch (the judge passes the base it was given); otherwise the default rule.
let base, mergeBase, head;
if (args.base) {
  const mb = git(top, ["merge-base", args.base, "HEAD"]);
  if (!mb.ok) {
    console.error(`verify: cannot find the base ${args.base}. Nothing was verified.`);
    process.exit(2);
  }
  ({ base, mergeBase, head } = { base: args.base, mergeBase: mb.out, head: git(top, ["rev-parse", "HEAD"]).out });
} else ({ base, mergeBase, head } = resolveBase(top, workflowConfig.branchStrategy));
const prefix = rootRel ? `${rootRel}/` : "";
const changed = changedFiles(top, mergeBase)
  .filter((f) => f.startsWith(prefix))
  .map((f) => f.slice(prefix.length));

const tasks = readTasks(root);
const feature = args.feature ?? inProgress(tasks).find((t) => t.feature)?.feature ?? "_run";
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const evidence = path.join(root, ".pmaster", "evidence", feature, stamp);
mkdirSync(path.join(evidence, "logs"), { recursive: true });
const logFile = (name) => path.join(evidence, "logs", `${name}.log`);

const result = { verdict: null, root: rootRel || ".", commit: head, base, mergeBase, startedAt: new Date().toISOString(),
  changed, checks: [], acceptance: [], red: [], schema: [], testCount: null, tasks: null };

// 1. acceptance.json schema
const sets = loadAll(root);
for (const s of sets) result.schema.push({ feature: s.feature, file: s.rel, status: s.errors.length ? "fail" : "pass", errors: s.errors });

// 2. TASKS.md verify fields; an In Progress feature task needs criteria to check against
result.tasks = checkVerifyFields(tasks);
for (const t of inProgress(tasks)) {
  if (t.feature && !sets.some((s) => s.feature === t.feature)) {
    result.schema.push({ feature: t.feature, file: `product/features/${t.feature}/acceptance.json`, status: "fail",
      errors: [`${t.id} is In Progress for feature ${t.feature}, but product/features/${t.feature}/acceptance.json does not exist. Write the criteria first.`] });
  }
}

// 3. test count and skips against the merge-base
result.testCount = compareTestCounts({ top, rootRel, root, mergeBase });

// 4. base checks
for (const check of selectChecks({ root, changed, all: args.all, mergeBase, head, config: workflowConfig })) {
  const r = runCheck(check, root, logFile(check.name));
  result.checks.push(r);
}

// 5. every acceptance item, every run (the regression set)
for (const s of sets) {
  for (const item of s.items) {
    const name = `acceptance-${s.feature}-${item.id}`;
    const r = runWithRetry(item.verify, root, logFile(name), 600);
    const reason = r.status === "inconclusive" ? "a tool is missing or the wrong version. Run scripts/doctor." : undefined;
    result.acceptance.push({ feature: s.feature, id: item.id, command: item.verify, status: r.status, exitCode: r.exitCode, attempts: r.attempts, log: logFile(name), output: r.output, reason });
  }
}

// 6. red check for items new since the merge-base
result.criteriaChanged = weakenedCriteria({ top, rootRel, mergeBase, sets });
result.red = checkRed({ top, rootRel, root, mergeBase, items: newItems({ top, rootRel, mergeBase, sets }) });
for (const r of result.red) {
  if (r.output !== undefined) writeFileSync(logFile(`red-${r.feature}-${r.id}`), r.output);
}

// Verdict
const rows = [
  ...result.schema.flatMap((s) => (s.status === "fail" ? s.errors.map((e) => ({ kind: "schema", name: s.file, status: "fail", reason: e })) : [])),
  ...(result.tasks.status === "fail" ? [{ kind: "tasks", name: "TASKS.md", status: "fail", reason: result.tasks.reason }] : []),
  ...(result.testCount.status === "fail" ? [{ kind: "tests", name: "test count", status: "fail", reason: result.testCount.reason }] : []),
  ...result.checks.map((c) => ({ kind: "check", name: c.name, status: c.status, reason: c.reason, log: c.log, output: c.output })),
  ...result.acceptance.map((a) => ({ kind: "acceptance", name: `${a.feature}/${a.id}`, status: a.status, reason: a.reason, log: a.log, output: a.output })),
  ...result.red.map((r) => ({ kind: "red", name: `${r.feature}/${r.id}`, status: r.status, reason: r.reason })),
  ...result.criteriaChanged.map((c) => ({ kind: "criteria", name: `${c.feature}/${c.id}`, status: "fail",
    reason: c.kind === "removed"
      ? `this approved criterion was removed (verify was "${c.was}"). Removing an existing criterion needs human approval.`
      : `verify command changed from "${c.was}" to "${c.now}". Changing an existing criterion needs human approval. Add a new id instead.` })),
];
const bad = rows.filter((r) => r.status === "fail");
const unsure = rows.filter((r) => r.status === "inconclusive" || r.status === "flaky");
// INCONCLUSIVE counts as a failure for the same-failure limit too (agent-flow intent).
const failed = (bad.length ? bad : unsure).map((r) => ({ signature: signature(`${r.kind} ${r.name}`, r.output ?? r.reason ?? ""), symptom: errorLine(r.output ?? r.reason ?? "") }));
result.signatures = failed.map((f) => f.signature);
result.verdict = bad.length ? "NOT VERIFIED" : unsure.length ? "INCONCLUSIVE" : "VERIFIED";
const code = { VERIFIED: 0, "NOT VERIFIED": 1, INCONCLUSIVE: 2 }[result.verdict];

const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === "output" ? undefined : v)));
writeFileSync(path.join(evidence, "result.json"), `${JSON.stringify(strip(result), null, 2)}\n`);
if (result.verdict === "VERIFIED") {
  mkdirSync(path.join(root, ".pmaster", "state"), { recursive: true });
  writeFileSync(path.join(root, ".pmaster", "state", "last-verified.json"), `${JSON.stringify({ commit: head, at: result.startedAt, root: result.root })}\n`);
}

// Report
const rel = (p) => path.relative(process.cwd(), p) || ".";
// Same-failure limit (agent-flow AF8): consecutive runs failing with the same signature. The count lives in
// .pmaster/state/attempts.json (protected path); a VERIFIED run clears it. It never changes the verdict.
const maxSame = Number.isInteger(workflowConfig.maxSameFailure) && workflowConfig.maxSameFailure > 0 ? workflowConfig.maxSameFailure : 3;
const attemptsFile = path.join(root, ".pmaster", "state", "attempts.json");
let attempts = {};
try {
  attempts = JSON.parse(readFileSync(attemptsFile, "utf8")).counts ?? {};
} catch {}
const counts = {};
if (result.verdict !== "VERIFIED") for (const sig of new Set(result.signatures)) counts[sig] = (attempts[sig] ?? 0) + 1;
mkdirSync(path.dirname(attemptsFile), { recursive: true });
writeFileSync(attemptsFile, `${JSON.stringify({ updatedAt: result.startedAt, commit: head, counts }, null, 2)}\n`);
result.sameFailure = Object.entries(counts).filter(([, n]) => n >= maxSame).map(([sig, n]) => ({ signature: sig, count: n }));
if (result.sameFailure.length) {
  writeFileSync(path.join(evidence, "result.json"), `${JSON.stringify(strip(result), null, 2)}\n`);
  const progress = path.join(root, "product", "features", feature, "progress.md");
  const when = result.startedAt.slice(0, 16).replace("T", " ");
  const note = result.sameFailure.map((f) => `- ${when} same-failure: ${f.signature} ×${f.count} (limit ${maxSame}). Stopped; premises and attempts follow.\n`).join("");
  if (feature !== "_run" && existsSync(path.dirname(progress))) appendFileSync(progress, note);
  else appendFileSync(path.join(root, ".pmaster", "state", "same-failure.log"), note);
}

// Mistake log (self-correct SC3, SC5): failures of one task on a named branch, outside CI and the red phase.
// STOP is recorded in any phase. A logging problem never changes the verdict.
const mistakeLines = [];
if (result.verdict !== "VERIFIED") {
  try {
    const { key, count } = taskKey(rootRel, tasks, args.feature);
    const stopSigs = new Set(result.sameFailure.map((f) => f.signature));
    const file = mistakeLog(top);
    if (!recordable(top) || !file) {
      // judge and CI worktrees, or no git common dir: nothing to record
    } else if (!key) {
      if (count > 1) mistakeLines.push(`  note: ${count} tasks are In Progress; pass --feature <slug> to record this failure in .pmaster/mistakes.jsonl.`);
    } else {
      const red = redPhase({ top, rootRel, root, items: newItems({ top, rootRel, mergeBase, sets }) });
      // Only real failures are mistakes; INCONCLUSIVE and flaky rows are the environment (they still count toward STOP).
      const keep = red || result.verdict !== "NOT VERIFIED" ? failed.filter((f) => stopSigs.has(f.signature)) : failed;
      result.mistakes = recordVerify({ file, task: key, root: rootRel || ".", commit: head, failures: keep, stopSigs, files: changed, at: result.startedAt });
      if (red && !keep.length) mistakeLines.push("  note: red phase (new criteria, no implementation yet): failures are not recorded as mistakes.");
      for (const m of result.mistakes.filter((x) => x.created)) mistakeLines.push(`  mistake ${m.id} recorded. After fixing it, add the cause: scripts/mistakes note ${m.id} --cause "<one line>"`);
    }
  } catch (e) {
    mistakeLines.push(`  warning: could not record the mistake (${e.message}).`);
  }
}

if (result.mistakes) writeFileSync(path.join(evidence, "result.json"), `${JSON.stringify(strip(result), null, 2)}\n`);

const lines = [`verify: ${result.verdict} (root ${result.root}, base ${base ?? "none"}, merge-base ${mergeBase.slice(0, 7)})`];
if (mergeBase === head) lines.push("  note: merge-base is HEAD: only uncommitted changes are compared (new items, test counts).");
const ran = result.checks.length + result.acceptance.length + result.red.length;
lines.push(`  ran ${result.checks.length} checks, ${result.acceptance.length} acceptance items, ${result.red.length} red checks; tests ${result.testCount.base} -> ${result.testCount.current}`);
if (ran === 0) lines.push("  note: nothing changed since the merge-base and no acceptance items, so nothing ran.");
for (const r of [...bad, ...unsure]) {
  lines.push(`  ${r.status.padEnd(12)} ${r.kind} ${r.name}${r.reason ? `: ${r.reason}` : ""}${r.log ? ` (log ${rel(r.log)})` : ""}`);
  if (r.status === "fail" && r.output) lines.push(tail(r.output, 12).replace(/^/gm, "      | "));
}
if (unsure.some((r) => r.status === "flaky")) lines.push("  flaky = failed, then passed on rerun. It does not count as a pass; find the cause of the flakiness.");
if (unsure.some((r) => r.status === "inconclusive")) lines.push("  inconclusive = could not decide because of the environment. Run scripts/doctor; verify does not change the environment.");
for (const f of result.sameFailure) lines.push(`  STOP same-failure limit: "${f.signature}" failed ${f.count} times in a row (maxSameFailure ${maxSame}). Stop, write your premises and attempts in progress.md, and ask a person. Do not loosen the check.`);
lines.push(...mistakeLines);
lines.push(`Evidence: ${rel(evidence)}`);
console.log(lines.join("\n"));

if (process.env.GITHUB_STEP_SUMMARY) {
  const md = [`## verify (${result.root}): ${result.verdict}`, "", "| kind | name | status |", "|---|---|---|",
    ...rows.map((r) => `| ${r.kind} | ${r.name} | ${r.status} |`), ""];
  const diff = git(top, ["diff", mergeBase, "--", `${prefix}product/features/*/acceptance.json`]).out;
  md.push("### acceptance.json changes", "", diff ? `\`\`\`diff\n${diff}\n\`\`\`` : "none", "");
  // A baseline bump is the only trace that someone re-checked the reference, so reviewers must see it.
  const refStat = git(top, ["diff", "--stat", mergeBase, "--", `${prefix}docs/reference-code`]).out;
  const baselines = git(top, ["diff", mergeBase, "-G", "^- 기준 버전:", "--", `${prefix}docs/reference-code`]).out;
  md.push("### reference-code changes", "", refStat ? `\`\`\`\n${refStat}\n\`\`\`` : "none", "");
  if (baselines) md.push("#### baseline lines", "", `\`\`\`diff\n${baselines}\n\`\`\``, "");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n"));
}
process.exit(code);
