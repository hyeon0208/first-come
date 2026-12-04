// Claude Code Stop hook. Judging lives in scripts/verify; this only calls it and decides whether to block the stop.
// - No In Progress task in TASKS.md: allow (planning and question sessions are never blocked).
// - verify not VERIFIED: block with the failures, up to maxIterations (workflow.config.json) blocks in a row.
// - After that: allow, and record the stop and its cause in the feature's progress.md (escape hatch).
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inProgress, readTasks } from "./verify/tasks.mjs";

const root = process.env.CLAUDE_PROJECT_DIR ?? path.join(import.meta.dirname, "..", "..");
let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  // A malformed payload must not trap the session; treat it as a fresh stop.
}

// The root TASKS.md first, then tracked sub-project ones (examples/<name>/TASKS.md): a session started at the root
// works on a sub-project with `scripts/verify --root <dir>`, and that project's task list is the one in progress.
const ls = spawnSync("git", ["ls-files", "--", "*/TASKS.md"], { cwd: root, encoding: "utf8" });
const subs = ls.status === 0 ? ls.stdout.split("\n").filter(Boolean).map((f) => path.dirname(f)) : [];
let sub = "";
let active = [];
for (const dir of ["", ...subs]) {
  active = inProgress(readTasks(path.join(root, dir)));
  if (active.length) {
    sub = dir;
    break;
  }
}
if (active.length === 0) process.exit(0);

let max = 3;
try {
  max = JSON.parse(readFileSync(path.join(root, "workflow.config.json"), "utf8")).maxIterations ?? 3;
} catch {
  // Defaults to 3 when the config is missing or unreadable.
}

const stateDir = path.join(root, ".pmaster", "state");
const stateFile = path.join(stateDir, "stop-hook.json");
mkdirSync(stateDir, { recursive: true });
let state = { session: null, blocks: 0 };
try {
  state = JSON.parse(readFileSync(stateFile, "utf8"));
} catch {
  // First run.
}
// A stop that was not caused by this hook, or a new session, starts the count again.
if (!input.stop_hook_active || state.session !== input.session_id) state = { session: input.session_id ?? null, blocks: 0 };

const feature = active.find((t) => t.feature)?.feature;
const args = [path.join(root, "scripts", "verify"), ...(sub ? ["--root", sub] : []), ...(feature ? ["--feature", feature] : [])];
const r = spawnSync("bash", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const report = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
const verdict = report.match(/^verify: (VERIFIED|NOT VERIFIED|INCONCLUSIVE)/m)?.[1] ?? `exit ${r.status}`;

if (r.status === 0) {
  writeFileSync(stateFile, JSON.stringify({ session: state.session, blocks: 0 }));
  process.exit(0);
}

// verify reached the same-failure limit: blocking again would only repeat the failure. Let the agent stop and report.
if (/^\s+STOP same-failure limit/m.test(report)) {
  writeFileSync(stateFile, JSON.stringify({ session: state.session, blocks: 0 }));
  process.exit(0);
}

if (state.blocks < max) {
  state.blocks += 1;
  writeFileSync(stateFile, JSON.stringify(state));
  const reason = `scripts/verify: ${verdict} (stop blocked ${state.blocks}/${max}). Fix the failures below, then finish.\n${report.slice(-3000)}`;
  process.stdout.write(JSON.stringify({ decision: "block", reason }));
  process.exit(0);
}

// Escape hatch: allow the stop and leave a record for the human.
writeFileSync(stateFile, JSON.stringify({ session: state.session, blocks: 0 }));
const causes = [...report.matchAll(/^\s+(?:fail|inconclusive|flaky)\s+(\S+ \S+?):?\s/gm)].map((m) => m[1]).join(", ") || verdict;
const line = `- ${new Date().toISOString().slice(0, 16).replace("T", " ")} stop-hook: allowed stop after ${max} blocks, verdict ${verdict}, cause: ${causes} (human intervention needed)\n`;
const progress = feature ? path.join(root, sub, "product", "features", feature, "progress.md") : null;
if (progress && existsSync(path.dirname(progress))) appendFileSync(progress, line);
else appendFileSync(path.join(stateDir, "stop-hook.log"), line);
process.exit(0);
