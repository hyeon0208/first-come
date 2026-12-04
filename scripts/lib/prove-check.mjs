// Proof that a new check catches the mistake it is meant for (self-correct SC11). Three clean worktrees outside the
// repository, all at the base commit (the merge-base with the base branch, not HEAD: a correction arrives mid-task,
// where HEAD's own checks may fail anyway):
//   1. base + check          -> the run passes (the check does not flag the existing code)
//   2. base + repro          -> the run passes (the repro is not broken for another reason)
//   3. base + check + repro  -> the run fails  (2 and 3 differ only by the check, so the check caught it)
// Writes proof.md and proof.json next to the check patch (or --out). Exit 0 when all three hold, 1 otherwise, 2 on usage.
// Usage: scripts/prove-check --check <patch> --repro <patch> --run "<command>" [--root <path>] [--base <commit>] [--out <dir>]
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { git, resolveBase } from "./verify/git.mjs";

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tail = (s, n = 20) => s.trimEnd().split("\n").slice(-n).join("\n");
// Lines that name what failed (Gradle, vitest, node:test), so the proof shows it even when the tail is a summary.
const failing = (s) => s.split("\n").filter((l) => /\bFAILED\b|^\s*(✖|×|FAIL\b|not ok\b)/.test(l)).slice(0, 20).join("\n");
const TIMEOUT_MS = 30 * 60 * 1000;
function strategy(root, top) {
  for (const dir of [root, top]) {
    try {
      return JSON.parse(readFileSync(path.join(dir, "workflow.config.json"), "utf8")).branchStrategy;
    } catch {}
  }
  return undefined;
}

const CASES = [
  { name: "1 base + check", patches: ["check"], expect: "pass", why: "the base fails with the check: propose only, do not apply" },
  { name: "2 base + repro", patches: ["repro"], expect: "pass", why: "the repro breaks the run without the check: rewrite the repro" },
  { name: "3 base + check + repro", patches: ["check", "repro"], expect: "fail", why: "the check does not catch the repro" },
];

function runCase(top, base, rootRel, run, patchFiles, c) {
  const wt = path.join(mkdtempSync(path.join(tmpdir(), "pmx-prove-")), "wt");
  try {
    const add = git(top, ["worktree", "add", "-q", "--detach", wt, base]);
    if (!add.ok) return { ...c, exit: null, ok: false, output: `git worktree add failed: ${add.err}` };
    for (const p of c.patches) {
      const a = git(wt, ["apply", patchFiles[p]]);
      if (!a.ok) return { ...c, exit: null, ok: false, output: `${p} patch does not apply at ${base.slice(0, 7)}: ${a.err}` };
    }
    spawnSync(path.join(SCRIPTS, "worktree-deps"), [wt], { encoding: "utf8" });
    const r = spawnSync("bash", ["-c", run], { cwd: path.join(wt, rootRel), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS });
    const exit = r.status;
    const all = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    // A signal or the timeout is not a verdict: the run did not finish, so it proves nothing either way.
    if (exit === null) return { ...c, exit, ok: false, why: `the run did not finish (${r.error?.code === "ETIMEDOUT" ? "timed out" : `signal ${r.signal}`})`, failing: failing(all), output: tail(all) };
    return { ...c, exit, ok: c.expect === "pass" ? exit === 0 : exit !== 0, failing: failing(all), output: tail(all) };
  } finally {
    git(top, ["worktree", "remove", "--force", wt]);
    rmSync(path.dirname(wt), { recursive: true, force: true });
    git(top, ["worktree", "prune"]);
  }
}

export function proveCheck(argv, cwd = process.cwd()) {
  const { values: v } = parseArgs({ args: argv, options: {
    check: { type: "string" }, repro: { type: "string" }, run: { type: "string" },
    root: { type: "string" }, base: { type: "string" }, out: { type: "string" },
  } });
  if (!v.check || !v.repro || !v.run) return { code: 2, out: "usage: scripts/prove-check --check <patch> --repro <patch> --run \"<command>\" [--root <path>] [--base <commit>] [--out <dir>]" };
  const root = path.resolve(cwd, v.root ?? ".");
  const top = git(root, ["rev-parse", "--show-toplevel"]).out;
  if (!top) return { code: 2, out: `prove-check: ${root} is not inside a git repository.` };
  const rootRel = path.relative(realpathSync(top), realpathSync(root));
  const patchFiles = { check: path.resolve(cwd, v.check), repro: path.resolve(cwd, v.repro) };
  const baseRef = v.base ?? resolveBase(top, strategy(root, top)).mergeBase;
  const base = git(top, ["rev-parse", "--verify", `${baseRef}^{commit}`]).out;
  if (!base) return { code: 2, out: `prove-check: base ${baseRef} is not a commit.` };

  const results = CASES.map((c) => runCase(top, base, rootRel, v.run, patchFiles, c));
  const failed = results.find((r) => !r.ok);
  const proven = !failed;
  const out = path.resolve(cwd, v.out ?? path.dirname(patchFiles.check));
  mkdirSync(out, { recursive: true });
  const proof = { proven, reason: failed ? failed.why : "", base, root: rootRel || ".", run: v.run, check: patchFiles.check, repro: patchFiles.repro,
    cases: results.map(({ name, patches, expect, exit, ok, failing, output }) => ({ name, patches, expect, exit, ok, failing, output })) };
  writeFileSync(path.join(out, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  writeFileSync(path.join(out, "proof.md"), [
    `# proof: ${proven ? "PROVEN" : "NOT PROVEN"}`, "",
    `- base: ${base}`, `- root: ${proof.root}`, `- run: \`${v.run}\``, ...(failed ? [`- reason: ${failed.why}`] : []), "",
    ...results.flatMap((r) => [`## ${r.name}: expect ${r.expect}, exit ${r.exit ?? "-"} ${r.ok ? "ok" : "WRONG"}`, "",
      ...(r.failing ? ["failing lines:", "", "```", r.failing, "```", ""] : []), "output (last 20 lines):", "", "```", r.output, "```", ""]),
  ].join("\n"));
  const lines = results.map((r) => `  ${r.ok ? "ok   " : "WRONG"} ${r.name}: expect ${r.expect}, exit ${r.exit ?? "-"}`);
  return { code: proven ? 0 : 1, out: [`prove-check: ${proven ? "PROVEN" : `NOT PROVEN (${failed.why})`}`, ...lines, `Proof: ${path.join(out, "proof.md")}`].join("\n") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = proveCheck(process.argv.slice(2));
  console.log(r.out);
  process.exit(r.code);
}
