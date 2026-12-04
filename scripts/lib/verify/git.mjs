// Git helpers: comparison base, changed files, files at a commit.
import { spawnSync } from "node:child_process";
import path from "node:path";

export function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

const exists = (cwd, ref) => git(cwd, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]).ok;

// Base = merge-base with the default branch, the same rule locally and in CI.
// PR CI compares with the PR's target branch; elsewhere the local default branch, else its remote copy.
// gitflow feature branches are cut from dev, so dev is tried first (falls back to the default branch when absent).
export function resolveBase(cwd, strategy = "main") {
  const candidates = [];
  if (process.env.GITHUB_BASE_REF) candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  if (strategy === "gitflow") candidates.push("dev", "origin/dev");
  const originHead = git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const name = originHead.ok ? originHead.out.replace(/^origin\//, "") : "main";
  candidates.push(name, `origin/${name}`);
  const head = git(cwd, ["rev-parse", "HEAD"]).out;
  for (const ref of candidates) {
    if (!exists(cwd, ref)) continue;
    const mb = git(cwd, ["merge-base", ref, "HEAD"]);
    if (mb.ok) return { base: ref, mergeBase: mb.out, head };
  }
  return { base: null, mergeBase: head, head };
}

// Files changed since the merge-base, including uncommitted and untracked ones, relative to the git top level.
export function changedFiles(top, mergeBase) {
  const diff = git(top, ["diff", "--name-only", mergeBase]).out;
  const untracked = git(top, ["ls-files", "--others", "--exclude-standard"]).out;
  return [...new Set(`${diff}\n${untracked}`.split("\n").filter(Boolean))];
}

export function filesAt(top, commit, dir) {
  const r = git(top, ["ls-tree", "-r", "--name-only", commit, "--", dir || "."]);
  return r.ok ? r.out.split("\n").filter(Boolean) : [];
}

export function showAt(top, commit, file) {
  const r = git(top, ["show", `${commit}:${file}`]);
  return r.ok ? r.out : null;
}

export function toTop(rootRel, p) {
  return rootRel ? path.posix.join(rootRel, p) : p;
}
