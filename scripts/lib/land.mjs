// Lands a verified change according to workflow.config.json (agent-flow AF2):
// - Always on a feature branch. Commits only when scripts/verify is VERIFIED and scripts/audit-run passes.
// - main strategy: mainAutoCommit=true fast-forwards main to the feature commit (and pushes main when autoPush is true);
//   false leaves main alone and prints the command a person runs to approve: scripts/land --to-main, which runs
//   verify and audit-run again on the branch head before main moves.
// - gitflow: pushes the feature branch and opens a pull request to dev with the acceptance results. Never merges.
// Usage: scripts/land [--root <path>] [--message <msg>] [--to-main]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { inProgress, readTasks } from "./verify/tasks.mjs";

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROTECTED_BRANCHES = new Set(["main", "dev"]);

function run(cmd, args, cwd, env = process.env) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, code: r.status, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}
const git = (cwd, ...args) => run("git", args, cwd);

function readConfig(root) {
  try {
    return JSON.parse(readFileSync(path.join(root, "workflow.config.json"), "utf8"));
  } catch {
    return {};
  }
}

// The commit message: --message, else the commit: field of the In Progress task,
// else of the one task line this change stages into TASKS.md (pmx-run moves the task to Completed before landing).
const COMMIT_FIELD = /->\s*commit:\s*(.*?)\s*(?:->|$)/;
function commitMessage(root, given) {
  if (given) return given;
  if (!existsSync(path.join(root, "TASKS.md"))) return null;
  const line = readFileSync(path.join(root, "TASKS.md"), "utf8").split("\n");
  const task = inProgress(readTasks(root))[0];
  if (task) return line.find((l) => l.includes(task.id) && COMMIT_FIELD.test(l))?.match(COMMIT_FIELD)?.[1] || null;
  const added = git(root, "diff", "--cached", "-U0", "--", "TASKS.md").out.split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++") && COMMIT_FIELD.test(l));
  return added.length === 1 ? added[0].match(COMMIT_FIELD)[1] || null : null;
}

function prBody(result, audit, evidence, landed) {
  const rows = (result.acceptance ?? []).map((a) => `| ${a.feature}/${a.id} | ${a.status} |`);
  const checks = (result.checks ?? []).map((c) => `| ${c.name} | ${c.status} |`);
  return [
    `verify: **${result.verdict}** (base ${result.base}, commit ${String(landed).slice(0, 7)}; verify ran on its staged tree)`,
    "",
    "### Acceptance",
    rows.length ? ["| item | status |", "|---|---|", ...rows].join("\n") : "no acceptance items",
    "",
    "### Checks",
    checks.length ? ["| check | status |", "|---|---|", ...checks].join("\n") : "none",
    "",
    `tests ${result.testCount?.base ?? "?"} -> ${result.testCount?.current ?? "?"}`,
    "",
    `Evidence: ${evidence ?? "none"} (result.json and check logs; CI uploads its own run as the verify-evidence artifact)`,
    "",
    "### audit-run",
    "```",
    audit.trim(),
    "```",
    "",
    "Merge is left to a person. Protected paths listed above need CODEOWNERS review.",
  ].join("\n");
}

export function land(argv, env = process.env) {
  const { values } = parseArgs({ args: argv, options: { root: { type: "string" }, message: { type: "string" }, "to-main": { type: "boolean" } } });
  const root = path.resolve(values.root ?? ".");
  const cfg = readConfig(root);
  const strategy = cfg.branchStrategy ?? "main";
  const out = [];
  const say = (s) => out.push(s);

  const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").out;
  if (values["to-main"]) {
    // A person approved main: check the branch head again (commits may have been added since it landed), then fast-forward.
    if (strategy !== "main") return { code: 2, out: ["land: --to-main is only for the main strategy; gitflow lands through a pull request."] };
    if (PROTECTED_BRANCHES.has(branch)) return { code: 2, out: ["land: run --to-main from the feature branch."] };
    const dirty = git(root, "status", "--porcelain", "--untracked-files=all", "--", ".").out;
    if (dirty) return { code: 2, out: ["land: --to-main needs a clean working tree, so the checks see exactly what main gets. Commit or remove:", ...dirty.split("\n").map((l) => `  ${l}`)] };
    if (!gates(root, env, say).ok) {
      say("land: main is unchanged.");
      return { code: 1, out };
    }
    return toMain(root, branch, cfg, say) ? { code: 0, out } : { code: 1, out };
  }
  if (PROTECTED_BRANCHES.has(branch) || branch === "HEAD") {
    return { code: 2, out: [`land: you are on ${branch}. Work on a feature branch (feat/<name>), then land.`] };
  }
  // The commit must be exactly what verify checked: nothing unstaged or untracked left behind.
  const status = git(root, "status", "--porcelain", "--untracked-files=all", "--", ".").out.split("\n").filter(Boolean);
  const loose = status.filter((l) => !/^[MADRC] /.test(l));
  if (loose.length) {
    return { code: 2, out: ["land: stage every change you mean to commit (git add <files>) and remove the rest. Not staged:", ...loose.map((l) => `  ${l}`)] };
  }
  // Nothing staged (pmx-run committed the feature and any correction itself): no message is needed to land HEAD.
  const message = status.length ? commitMessage(root, values.message) : null;
  if (status.length && !message) return { code: 2, out: ["land: no commit message. Pass --message or add `-> commit: <message>` to the In Progress task."] };

  const g = gates(root, env, say);
  if (!g.ok) {
    say("land: nothing was committed.");
    return { code: 1, out };
  }
  const { result, audit, evidence } = g;

  if (status.length) {
    const c = git(root, "commit", "-q", "-m", message);
    if (!c.ok) {
      say(`land: git commit failed: ${c.err}`);
      return { code: 1, out };
    }
    say(`land: committed on ${branch}: ${message}`);
  } else say(`land: nothing to commit on ${branch}; landing its last commit.`);

  if (strategy === "gitflow") {
    const push = git(root, "push", "-u", "origin", branch);
    if (!push.ok) {
      say(`land: push failed: ${push.err}`);
      return { code: 1, out };
    }
    say(`land: pushed ${branch}`);
    const existing = run("gh", ["pr", "view", branch, "--json", "url", "-q", ".url"], root, env);
    if (existing.ok && existing.out) {
      say(`land: pull request already open: ${existing.out}`);
      return { code: 0, out };
    }
    const pr = run("gh", ["pr", "create", "--base", "dev", "--head", branch, "--title", message ?? git(root, "log", "-1", "--format=%s").out.trim(), "--body", prBody(result, audit.out, evidence, git(root, "rev-parse", "HEAD").out.trim())], root, env);
    if (!pr.ok) {
      say(`land: gh pr create failed: ${pr.err}`);
      return { code: 1, out };
    }
    say(`land: pull request to dev: ${pr.out}. Merging is left to a person.`);
    return { code: 0, out };
  }

  if (cfg.mainAutoCommit === true) return toMain(root, branch, cfg, say) ? { code: 0, out } : { code: 1, out };
  say(`land: main is unchanged (mainAutoCommit is false). To approve, a person runs: scripts/land --to-main (from ${branch}).`);
  return { code: 0, out };
}

// verify must be VERIFIED and audit-run must pass, in that order.
function gates(root, env, say) {
  const verify = run(path.join(SCRIPTS, "verify"), ["--root", root], root, env);
  const evidence = verify.out.match(/^Evidence: (.+)$/m)?.[1];
  say(verify.out.split("\n")[0] ?? "verify: no output");
  if (verify.code !== 0) {
    say("land: verify is not VERIFIED.");
    return { ok: false };
  }
  const audit = run(path.join(SCRIPTS, "audit-run"), [root], root, env);
  say(audit.out.split("\n").at(-1) ?? "audit-run: no output");
  if (audit.code !== 0) {
    say(audit.out);
    say("land: audit-run did not pass.");
    return { ok: false };
  }
  const result = evidence && existsSync(path.resolve(root, evidence, "result.json")) ? JSON.parse(readFileSync(path.resolve(root, evidence, "result.json"), "utf8")) : { verdict: "VERIFIED" };
  return { ok: true, result, audit, evidence };
}

function toMain(root, branch, cfg, say) {
  const ff = git(root, "fetch", ".", `${branch}:main`);
  if (!ff.ok) {
    say(`land: main cannot fast-forward to ${branch} (${ff.err.split("\n")[0]}). Rebase ${branch} on main, verify again, then land.`);
    return false;
  }
  say(`land: main fast-forwarded to ${branch}.`);
  if (cfg.autoPush === true) {
    const push = git(root, "push", "origin", "main");
    if (!push.ok) {
      say(`land: push of main failed: ${push.err}`);
      return false;
    }
    say("land: pushed main.");
  }
  return true;
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  const r = land(process.argv.slice(2));
  console.log(r.out.join("\n"));
  process.exit(r.code);
}
