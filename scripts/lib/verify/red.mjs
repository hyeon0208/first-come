// Red check: a new acceptance item must fail at the commit that first added it (criterion and tests before the code).
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { filesAt, git, showAt, toTop } from "./git.mjs";
import { parse } from "./acceptance.mjs";
import { isToolError, sh } from "./run.mjs";

// The test the command names did not exist yet: that is a missing test, not a red result.
const NO_TESTS = [/No tests found for given includes/, /No test files found/, /could not find test files?/i, /no tests? (were )?found/i];

const ids = (text) => {
  const { doc } = parse(text ?? "");
  return new Set(Array.isArray(doc?.items) ? doc.items.map((i) => i?.id) : []);
};

// Items in the working tree that the merge-base did not have.
export function newItems({ top, rootRel, mergeBase, sets }) {
  const out = [];
  for (const set of sets) {
    const before = ids(showAt(top, mergeBase, toTop(rootRel, set.rel)));
    for (const item of set.items) if (!before.has(item.id)) out.push({ feature: set.feature, rel: set.rel, item });
  }
  return out;
}

// Existing criteria that were weakened since the merge-base: a changed verify command, a removed item, or a removed
// acceptance.json. Changing or dropping an approved criterion is a human decision (agent-flow AF6).
export function weakenedCriteria({ top, rootRel, mergeBase, sets }) {
  const out = [];
  const prefix = rootRel ? `${rootRel}/` : "";
  const current = new Map(sets.map((s) => [s.rel, s]));
  const baseFiles = filesAt(top, mergeBase, `${prefix}product/features`)
    .filter((f) => /\/acceptance\.json$/.test(f))
    .map((f) => f.slice(prefix.length));
  for (const rel of baseFiles) {
    const { doc } = parse(showAt(top, mergeBase, toTop(rootRel, rel)) ?? "");
    const before = Array.isArray(doc?.items) ? doc.items.filter((i) => i && typeof i.id === "string") : [];
    const feature = rel.split("/").at(-2);
    const set = current.get(rel);
    const now = new Map((set?.items ?? []).map((i) => [i.id, i.verify]));
    for (const item of before) {
      if (!now.has(item.id)) out.push({ feature, id: item.id, kind: "removed", was: item.verify });
      else if (now.get(item.id) !== item.verify) out.push({ feature, id: item.id, kind: "changed", was: item.verify, now: now.get(item.id) });
    }
  }
  return out;
}

function introducingCommit(top, mergeBase, file, id) {
  const commits = git(top, ["rev-list", "--reverse", `${mergeBase}..HEAD`, "--", file]).out.split("\n").filter(Boolean);
  return commits.find((c) => ids(showAt(top, c, file)).has(id)) ?? null;
}

// node_modules folders are not in git; link the current ones so old commits can run their tests.
function linkNodeModules(root, wtRoot) {
  const dirs = [".", ...readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)];
  for (const d of dirs) {
    const src = path.join(root, d, "node_modules");
    const dst = path.join(wtRoot, d, "node_modules");
    if (existsSync(src) && existsSync(path.join(wtRoot, d)) && !existsSync(dst)) symlinkSync(src, dst, "dir");
  }
}

export function checkRed({ top, rootRel, root, mergeBase, items }) {
  const results = [];
  const byCommit = new Map();
  for (const n of items) {
    const commit = introducingCommit(top, mergeBase, toTop(rootRel, n.rel), n.item.id);
    if (!commit) {
      results.push({ feature: n.feature, id: n.item.id, commit: null, status: "fail",
        reason: "not committed yet. Commit the acceptance item with its failing tests first (before the implementation), then run verify again." });
      continue;
    }
    if (!byCommit.has(commit)) byCommit.set(commit, []);
    byCommit.get(commit).push(n);
  }
  for (const [commit, group] of byCommit) {
    const wt = mkdtempSync(path.join(tmpdir(), "pmx-red-"));
    rmSync(wt, { recursive: true });
    const added = git(top, ["worktree", "add", "--detach", "-q", wt, commit]);
    if (!added.ok) {
      for (const n of group) {
        results.push({ feature: n.feature, id: n.item.id, commit, status: "inconclusive", reason: `could not check out ${commit.slice(0, 7)} for the red check: ${added.err}` });
      }
      continue;
    }
    try {
      const wtRoot = path.join(wt, rootRel);
      linkNodeModules(root, wtRoot);
      for (const n of group) {
        // The current command runs at the old commit, so a command cannot be swapped after the red commit.
        const r = sh(n.item.verify, wtRoot, 600);
        const short = commit.slice(0, 7);
        let status = "pass";
        let reason;
        if (r.status === 0) {
          status = "fail";
          reason = `already passed at ${short}, the commit that added it. Commit the criterion and a failing test before the implementation.`;
        } else if (NO_TESTS.some((re) => re.test(r.output))) {
          status = "fail";
          reason = `its test did not exist yet at ${short}, the commit that added it. Commit the criterion together with a failing test, then the implementation.`;
        } else if (isToolError(r.status, r.output)) {
          status = "inconclusive";
          reason = `could not run at ${short} (tool problem, not a red result). Run scripts/doctor.`;
        }
        results.push({ feature: n.feature, id: n.item.id, commit, status, reason, exitCode: r.status, output: r.output });
      }
    } finally {
      git(top, ["worktree", "remove", "--force", wt]);
    }
  }
  return results;
}
