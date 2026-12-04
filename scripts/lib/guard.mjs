#!/usr/bin/env node
// PreToolUse guard (agent-flow). Reads the hook JSON on stdin and exits 2 to block a call that would write a
// protected path or bypass the workflow (direct push to main/dev, merge, --no-verify, hooksPath, deploy, .env commit).
// This is the first layer only. It parses commands, so code that writes files itself (node -e, python -c, a script
// file) gets through; pre-push, CODEOWNERS, branch protection and CI are the layers that enforce.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Protected paths, relative to the project root, matched in lower case (APFS is case-insensitive by default).
// Patterns with (^|\/) also match inside sub-projects such as examples/example-domain/.
export const PROTECTED = [
  /(^|\/)\.claude(\/|$)/,
  /(^|\/)\.githooks(\/|$)/,
  /^\.github(\/|$)/,
  /^\.git\/(config|hooks(\/|$)|info(\/|$))/,
  /^scripts\/[^/]+$/, // every top-level script: verify, audit-run, land, doctor, check-*, dev-up, worktree-deps
  /^scripts\/lib(\/|$)/,
  /(^|\/)workflow\.(config|schema)\.json$/,
  // acceptance.json is not here (AF15): the agent writes new criteria; verify fails on changed or removed approved items, CODEOWNERS reviews the rest.
  /(^|\/)\.pmaster\/state(\/|$)/,
  /(^|\/)eslint\.(config|rules)\.[cm]?[jt]s$/,
  /(^|\/)eslint-rules\.test\.ts$/,
  /(^|\/)eslint-fixtures(\/|$)/,
  /(^|\/)src\/test\/kotlin\/(.+\/)?architecture(\/|$)/,
  /(^|\/)src\/test\/fixtures\/architecture(\/|$)/,
];

// CODEOWNERS lines for the protected paths above (P9, pmx-init). The one source for pmaster's .github/CODEOWNERS and
// the file pmx-init writes; `needs` names a folder the line only applies to. .git/ and .pmaster/state/ are not in git.
export const CODEOWNERS = [
  { glob: "/.claude/" },
  { glob: "/.githooks/" },
  { glob: "/.github/" },
  { glob: "/scripts/" },
  { glob: "workflow.config.json" },
  { glob: "workflow.schema.json" },
  { glob: "**/acceptance.json" },
  { glob: "eslint.config.*", needs: "frontend" },
  { glob: "eslint.rules.*", needs: "frontend" },
  { glob: "eslint-rules.test.ts", needs: "frontend" },
  { glob: "eslint-fixtures/", needs: "frontend" },
  { glob: "**/architecture/", needs: "backend" },
];

export function codeownersText(owner, has = () => true) {
  const lines = CODEOWNERS.filter((l) => !l.needs || has(l.needs)).map((l) => `${l.glob} @${owner}`);
  return `# Protected paths need a person (agent-flow). Generated from CODEOWNERS in scripts/lib/guard.mjs; keep in step with PROTECTED.\n${lines.join("\n")}\n`;
}

export function isProtectedRel(rel) {
  const r = rel.split(path.sep).join("/").toLowerCase();
  if (r === "" || r === ".." || r.startsWith("../")) return false;
  return PROTECTED.some((re) => re.test(r));
}

const TMP_ROOTS = [...new Set(["/tmp", "/private/tmp", "/var/folders", "/private/var/folders", os.tmpdir()])];
const underTmp = (abs) => TMP_ROOTS.some((t) => abs === t || abs.startsWith(`${t}/`));

function expand(word, ctx) {
  return word
    .replace(/^~(?=\/|$)/, os.homedir())
    .replace(/\$\{?CLAUDE_PROJECT_DIR\}?/g, ctx.root)
    .replace(/\$\{?(PWD)\}?/g, ctx.cwd)
    .replace(/\$\{?HOME\}?/g, os.homedir());
}

function absPath(word, ctx) {
  return path.resolve(ctx.cwd, expand(word, ctx));
}

export function isProtected(word, ctx) {
  if (!word) return false;
  return isProtectedRel(path.relative(ctx.root, absPath(word, ctx)));
}

// A folder that holds a protected path (the project root, `scripts`, `.pmaster`, `backend`): deleting or moving it
// removes what it holds. Tracked files come from git; `.pmaster/state` is not tracked, so it is looked for on disk.
export function holdsProtected(word, ctx) {
  if (!word) return false;
  const abs = absPath(word, ctx);
  const rel = path.relative(ctx.root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return ctx.root === abs || ctx.root.startsWith(`${abs}/`);
  if (isProtectedRel(rel)) return true;
  if (!existsSync(abs)) return false;
  const tracked = spawnSync("git", ["ls-files", "-z", "--", rel || "."], { cwd: ctx.root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (tracked.status === 0 && tracked.stdout.split("\0").some((f) => f && isProtectedRel(f))) return true;
  const state = spawnSync("find", [abs, "-name", "node_modules", "-prune", "-o", "-type", "d", "-path", "*/.pmaster/state", "-print", "-quit"], { encoding: "utf8" });
  return Boolean(state.stdout?.trim());
}

// Uncommitted changes to protected paths (a person's patch waiting to be committed).
function dirtyProtected(ctx) {
  const r = spawnSync("git", ["status", "--porcelain", "-z"], { cwd: ctx.root, encoding: "utf8" });
  if (r.status !== 0) return [];
  return r.stdout.split("\0").filter(Boolean).map((l) => l.slice(3)).filter((f) => isProtectedRel(f));
}

// Config is read from the project root given in ctx, never from another repository.
export function readConfig(root) {
  try {
    const f = path.join(root, "workflow.config.json");
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  } catch {
    return {};
  }
}

// main may be pushed directly only with the main strategy and autoPush. dev never.
export function pushAllowed(branch, cfg = {}) {
  if (branch === "main") return cfg.branchStrategy !== "gitflow" && cfg.autoPush === true;
  if (branch === "dev") return false;
  return true;
}

// Shell parsing: segments of words, honouring quotes; redirect targets kept apart; heredoc bodies skipped.
export function parse(cmd) {
  const segs = [];
  let words = [];
  let redirs = [];
  let inputs = [];
  let cur = null;
  let mode = null; // "redir" | "input" | "heredoc"
  const heredocs = [];
  // Command substitutions run too: $(...) and `...`, found only where the shell expands them (unquoted or inside
  // double quotes), never inside single quotes or heredoc bodies, which are data.
  const subs = [];
  const capture = (at) => {
    if (cmd[at] === "`") {
      const e = cmd.indexOf("`", at + 1);
      const end = e < 0 ? cmd.length : e;
      subs.push(cmd.slice(at + 1, end));
      return end + 1;
    }
    let depth = 0;
    let k = at + 1;
    for (; k < cmd.length; k++) {
      if (cmd[k] === "(") depth++;
      else if (cmd[k] === ")" && --depth === 0) break;
    }
    subs.push(cmd.slice(at + 2, k));
    return k + 1;
  };
  const isSub = (at) => cmd[at] === "`" || (cmd[at] === "$" && cmd[at + 1] === "(");
  const pushWord = () => {
    if (cur === null) return;
    if (mode === "redir") redirs.push(cur);
    else if (mode === "heredoc") heredocs.push(cur);
    else if (mode === "input") inputs.push(cur);
    else words.push(cur);
    mode = null;
    cur = null;
  };
  const endSeg = () => {
    pushWord();
    if (words.length || redirs.length) segs.push({ words, redirs, inputs });
    words = [];
    redirs = [];
    inputs = [];
  };
  let i = 0;
  while (i < cmd.length) {
    const c = cmd[i];
    if (c === "'") {
      const j = cmd.indexOf("'", i + 1);
      const e = j < 0 ? cmd.length : j;
      cur = (cur ?? "") + cmd.slice(i + 1, e);
      i = e + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = "";
      while (j < cmd.length && cmd[j] !== '"') {
        if (cmd[j] === "\\" && j + 1 < cmd.length) {
          s += cmd[j + 1];
          j += 2;
        } else if (isSub(j)) {
          const e = capture(j);
          s += cmd.slice(j, e);
          j = e;
        } else s += cmd[j++];
      }
      cur = (cur ?? "") + s;
      i = j + 1;
      continue;
    }
    if (c === "\\" && i + 1 < cmd.length) {
      if (cmd[i + 1] !== "\n") cur = (cur ?? "") + cmd[i + 1];
      i += 2;
      continue;
    }
    if (c === " " || c === "\t") {
      pushWord();
      i++;
      continue;
    }
    if (c === "\n") {
      endSeg();
      i++;
      // Skip heredoc bodies: lines up to each terminator.
      while (heredocs.length) {
        const term = heredocs.shift();
        while (i < cmd.length) {
          const nl = cmd.indexOf("\n", i);
          const line = cmd.slice(i, nl < 0 ? cmd.length : nl);
          i = nl < 0 ? cmd.length : nl + 1;
          if (line.replace(/^\t+/, "").trim() === term) break;
        }
      }
      continue;
    }
    if (c === ";" || c === "|" || (c === "&" && cmd[i + 1] !== ">")) {
      endSeg();
      i += (c === "&" || c === "|") && cmd[i + 1] === c ? 2 : 1;
      continue;
    }
    if (c === ">" || (c === "&" && cmd[i + 1] === ">")) {
      if (cur !== null && /^\d+$/.test(cur)) cur = null;
      else pushWord();
      i += c === "&" ? 2 : 1;
      if (cmd[i] === ">" || cmd[i] === "|") i++;
      if (cmd[i] === "&") {
        i++;
        while (/[\d-]/.test(cmd[i] ?? "")) i++;
        continue;
      }
      mode = "redir";
      continue;
    }
    if (c === "<") {
      pushWord();
      i++;
      if (cmd[i] === "<") {
        i++;
        if (cmd[i] === "<") {
          i++;
          mode = "input";
        } else {
          if (cmd[i] === "-") i++;
          mode = "heredoc";
        }
      } else mode = "input";
      continue;
    }
    if (isSub(i)) {
      const e = capture(i);
      cur = (cur ?? "") + cmd.slice(i, e);
      i = e;
      continue;
    }
    cur = (cur ?? "") + c;
    i++;
  }
  endSeg();
  segs.subs = subs;
  return segs;
}

const WRAPPERS = new Set(["env", "command", "exec", "nohup", "time", "sudo", "nice", "npx", "builtin"]);
const flags = (args) => args.filter((a) => a.startsWith("-"));
const operands = (args) => args.filter((a) => !a.startsWith("-"));
const shortLetters = (args) => args.filter((a) => /^-[a-zA-Z]+$/.test(a)).map((a) => a.slice(1)).join("");
const ENV_FILE = /(^|\/)\.env(\.[^/]*)?$/i;
const isEnvFile = (a) => ENV_FILE.test(a) && !/\.example$/i.test(a);
const GIT_PATH_SUBS = new Set(["checkout", "restore", "rm", "mv", "apply", "update-index"]);
const GIT_BUILTINS = new Set(["push", "commit", "config", "merge", "add", "checkout", "restore", "rm", "mv", "apply", "status", "log", "diff", "show", "fetch", "pull", "branch", "switch", "worktree", "stash", "rebase", "reset", "clean", "tag", "rev-parse", "update-index", "ls-files", "remote", "init", "clone"]);

function currentBranch(ctx) {
  const r = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ctx.cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function gitAlias(name, ctx) {
  const r = spawnSync("git", ["config", "--get", `alias.${name}`], { cwd: ctx.cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function checkGit(args, ctx, depth) {
  // Global options before the subcommand.
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    const a = args[i];
    if (a === "-c" || a === "-C" || a === "--git-dir" || a === "--work-tree" || a === "--namespace") {
      const v = args[i + 1] ?? "";
      if (a === "-c" && /^(core\.hookspath|alias\.)/i.test(v)) return "setting core.hooksPath or a git alias is not allowed";
      if (a === "-C") ctx = { ...ctx, cwd: absPath(v, ctx) };
      i += 2;
    } else {
      if (/^-c/.test(a) && /core\.hookspath|alias\./i.test(a)) return "setting core.hooksPath or a git alias is not allowed";
      if (/^--(git-dir|work-tree)=/.test(a) || /^-C./.test(a)) return "git with another --git-dir or --work-tree is not allowed through the agent";
      i++;
    }
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (!sub) return null;

  if (!GIT_BUILTINS.has(sub)) {
    const alias = gitAlias(sub, ctx);
    if (alias) return alias.startsWith("!") ? checkBash(`${alias.slice(1)} ${rest.join(" ")}`, ctx, depth + 1) : checkGit([...parse(alias)[0]?.words ?? [], ...rest], ctx, depth + 1);
  }

  if (sub === "push") {
    const fl = flags(rest);
    if (fl.includes("--no-verify")) return "git push --no-verify skips the pre-push hook";
    if (fl.some((f) => f === "-f" || f.startsWith("--force") || f === "--mirror")) return "force push is not allowed";
    if (/f/.test(shortLetters(rest))) return "force push is not allowed";
    const ops = operands(rest);
    const refspecs = ops.slice(1);
    if (refspecs.some((r) => r.startsWith("+"))) return "force push (+refspec) is not allowed";
    if (fl.includes("--all")) return "git push --all includes protected branches";
    const deleting = fl.includes("--delete") || fl.includes("-d");
    const targets = refspecs.length ? refspecs : [currentBranch(ctx) ?? ""];
    for (const r of targets) {
      let dest = r.includes(":") ? r.split(":").pop() : r;
      if (dest === "HEAD" || dest === "@") dest = currentBranch(ctx) ?? dest;
      dest = dest.replace(/^refs\/heads\//, "");
      if (["main", "dev"].includes(dest) && (deleting || r.startsWith(":") || !pushAllowed(dest, ctx.cfg))) return `direct push to ${dest} is not allowed (open a pull request)`;
    }
    return null;
  }
  if (sub === "commit") {
    if (rest.includes("--no-verify") || /n/.test(shortLetters(rest))) return "git commit --no-verify skips the pre-commit hook";
    return null;
  }
  if (sub === "merge") {
    if (rest.some((a) => a === "--abort" || a === "--quit")) return null;
    return "git merge is not allowed through the agent (the user merges)";
  }
  if (sub === "config") {
    // Reading is fine (`git config core.hooksPath`, `--get`, `--list`); setting, unsetting or editing is not.
    const keyAt = rest.findIndex((a) => /^(core\.hookspath|alias\.)/i.test(a));
    if (keyAt < 0) return null;
    const writes = rest.some((a) => /^--(unset|unset-all|add|replace-all|rename-section|remove-section|edit)$|^-e$/.test(a));
    const reads = rest.some((a) => /^--(get|get-all|get-regexp|list)$|^-l$/.test(a));
    if (writes || (!reads && operands(rest.slice(keyAt + 1)).length > 0)) return "changing core.hooksPath or git aliases is not allowed";
    return null;
  }
  if (sub === "clean") {
    if (rest.some((a) => a === "-n" || a === "--dry-run" || /^-[a-zA-Z]*n/.test(a))) return null;
    if (/[xX]/.test(shortLetters(rest))) return "git clean -x/-X also deletes ignored files such as .pmaster/state (needs a person)";
    if (operands(rest).some((a) => isProtected(a, ctx))) return "git clean on a protected path is not allowed";
    return null;
  }
  if (sub === "reset" && rest.includes("--hard")) {
    const dirty = dirtyProtected(ctx);
    if (dirty.length) return `git reset --hard would discard uncommitted changes to protected paths (${dirty.slice(0, 3).join(", ")})`;
    return null;
  }
  if (sub === "apply" || sub === "am") return checkGitPatch(sub, rest, ctx);
  if (sub === "add") {
    if (operands(rest).some(isEnvFile)) return "adding a .env file is not allowed (secrets)";
    return null;
  }
  if (GIT_PATH_SUBS.has(sub)) {
    const ops = operands(rest);
    if (ops.some((a) => isProtected(a, ctx))) return `git ${sub} on a protected path is not allowed`;
    if ((sub === "rm" || sub === "mv") && ops.some((a) => holdsProtected(a, ctx))) return `git ${sub} on a folder that holds protected paths is not allowed`;
  }
  return null;
}

// Files a patch writes (self-correct SC12): `diff --git`, `---` and `+++` paths with `strip` leading parts removed.
export function patchTargets(text, strip) {
  const out = new Set();
  const add = (p) => {
    p = p.replace(/^"|"$/g, "").replace(/\t.*$/, "");
    if (p === "/dev/null") return;
    out.add(p.split("/").slice(strip).join("/"));
  };
  for (const line of text.split("\n")) {
    const d = line.match(/^diff --git ("[^"]+"|\S+) ("[^"]+"|\S+)/);
    if (d) {
      add(d[1]);
      add(d[2]);
      continue;
    }
    const h = line.match(/^(?:---|\+\+\+) ("[^"]+"|[^\t]+)/);
    if (h) add(h[1].trim());
  }
  return [...out].filter(Boolean);
}

// A patch applied in `dir` must not write a protected path. A patch that cannot be read is blocked: it cannot be checked.
function patchWrites(files, dir, strip, ctx, what) {
  const rel = path.relative(ctx.root, dir);
  if (rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) return null; // another repository or a scratch worktree
  if (!files.length) return `${what} reads the patch from a pipe, so its files cannot be checked; pass the patch file`;
  for (const f of files) {
    let text;
    try {
      text = readFileSync(absPath(f, ctx), "utf8");
    } catch {
      return `${what}: cannot read the patch ${f} to check the files it writes`;
    }
    const hit = patchTargets(text, strip).find((t) => isProtected(path.join(dir, t), ctx));
    if (hit) return `${what} writes a protected path (${hit}); a person applies it with \`! ${what} …\``;
  }
  return null;
}

function gitTop(ctx) {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: ctx.cwd, encoding: "utf8" });
  if (r.status !== 0) return ctx.cwd;
  // git prints the real path (/private/var/... on macOS); keep it comparable with ctx.root.
  const top = r.stdout.trim();
  const real = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const root = real(ctx.root);
  return top === root || top.startsWith(`${root}/`) ? ctx.root + top.slice(root.length) : top;
}

function checkGitPatch(sub, rest, ctx) {
  if (sub === "am" && rest.some((a) => /^--(abort|quit|skip|show-current-patch)/.test(a))) return null;
  if (sub === "apply" && !rest.includes("--apply") && rest.some((a) => /^--(check|stat|numstat|summary)$/.test(a))) return null;
  let strip = 1;
  let dir = gitTop(ctx);
  const files = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (/^-p\d+$/.test(a)) strip = Number(a.slice(2));
    else if (a === "-p") strip = Number(rest[++i]);
    else if (a.startsWith("--directory=")) dir = path.join(dir, a.slice(12));
    else if (a === "--directory") dir = path.join(dir, rest[++i] ?? "");
    else if (/^--(exclude|include|whitespace|build-fake-ancestor|patch-format|resolvemsg)$/.test(a) || a === "-C") i++;
    else if (a === "--continue" || a === "-r" || a === "--resolved") return null;
    else if (!a.startsWith("-")) files.push(a);
  }
  return patchWrites([...files, ...(ctx.inputs ?? [])], dir, strip, ctx, `git ${sub}`);
}

// patch(1): -p<n> (no -p: check every strip level), -d <dir>, -i <file>, a target file operand, or stdin redirect.
function checkPatchCmd(args, ctx) {
  if (args.some((a) => a === "--dry-run" || a === "-C" || a === "--check")) return null;
  let strip = null;
  let dir = ctx.cwd;
  const files = [...(ctx.inputs ?? [])];
  const ops = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^-p\d+$/.test(a)) strip = Number(a.slice(2));
    else if (a === "-p" || a === "--strip") strip = Number(args[++i]);
    else if (a.startsWith("--strip=")) strip = Number(a.slice(8));
    else if (a === "-d" || a === "--directory") dir = absPath(args[++i] ?? "", ctx);
    else if (a === "-i" || a === "--input") files.push(args[++i] ?? "");
    else if (a.startsWith("--input=")) files.push(a.slice(8));
    else if (/^-[oBrVzY]$/.test(a)) i++;
    else if (!a.startsWith("-")) ops.push(a);
  }
  if (ops[0] && isProtected(path.resolve(dir, ops[0]), ctx)) return `patch writes a protected path (${ops[0]})`;
  if (ops[1]) files.push(ops[1]);
  if (ops[0] && !files.length) return null;
  for (const s of strip === null ? [0, 1, 2, 3] : [strip]) {
    const r = patchWrites(files, dir, s, ctx, "patch");
    if (r) return r;
  }
  return null;
}

function checkGh(args) {
  let i = 0;
  const words = [];
  while (i < args.length) {
    if (args[i] === "-R" || args[i] === "--repo") i += 2;
    else if (args[i].startsWith("--repo=")) i++;
    else words.push(args[i++]);
  }
  if (words[0] === "pr" && words[1] === "merge") return "gh pr merge is not allowed (the user merges)";
  if (words[0] === "api") {
    const text = words.slice(1).join(" ");
    if (/\/merges?(\/|\s|$)|mergePullRequest|enablePullRequestAutoMerge/.test(text)) return "merging through gh api is not allowed (the user merges)";
    if (/\/protection(\/|\s|$)|\/rulesets/.test(text) && /-X\s*(DELETE|PUT|PATCH|POST)|--method\s*(DELETE|PUT|PATCH|POST)|-f\s|-F\s|--field|--input/i.test(text)) return "changing branch protection through gh api is not allowed";
  }
  return null;
}

const DEPLOY = [
  [/^terraform$/, (a) => ["apply", "destroy", "import"].includes(operands(a)[0])],
  [/^kubectl$/, (a) => ["apply", "create", "delete", "replace", "rollout", "scale", "patch", "set", "edit"].includes(operands(a)[0])],
  [/^helm$/, (a) => ["install", "upgrade", "uninstall", "rollback", "delete"].includes(operands(a)[0])],
  [/^vercel$/, (a) => operands(a).length === 0 || ["deploy", "promote", "rollback", "redeploy", "alias"].includes(operands(a)[0]) || a.includes("--prod")],
  [/^(fly|flyctl)$/, (a) => operands(a)[0] === "deploy"],
  [/^docker$/, (a) => operands(a)[0] === "push"],
  [/^(gcloud|aws|az)$/, (a) => operands(a).includes("deploy")],
  [/^npm$/, (a) => operands(a)[0] === "publish"],
];

function rmTargets(bin, args) {
  if (bin === "find") return args.includes("-delete") ? operands(args).slice(0, 1) : [];
  return operands(args);
}

function checkSegment(words, ctx, depth) {
  let w = words.map((x) => expand(x, ctx));
  while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w = w.slice(1);
  while (w.length && WRAPPERS.has(path.basename(w[0]))) {
    w = w.slice(1);
    while (w.length && (w[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w = w.slice(1);
  }
  if (!w.length) return null;
  const bin = path.basename(w[0]);
  const args = w.slice(1);

  if (/^(bash|sh|zsh|dash|ksh)$/.test(bin)) {
    const ci = args.findIndex((a) => /^-[a-z]*c$/.test(a));
    if (ci >= 0) return checkBash(args[ci + 1] ?? "", ctx, depth + 1);
    return null;
  }
  if (bin === "eval") return checkBash(args.join(" "), ctx, depth + 1);
  if (bin === "git") return checkGit(args, ctx, depth);
  if (bin === "gh") return checkGh(args);
  if (bin === "patch") return checkPatchCmd(args, ctx);
  for (const [re, test] of DEPLOY) if (re.test(bin) && test(args)) return `${bin} ${operands(args)[0] ?? ""} is a deploy or publish command (needs a person)`.replace(/ +\(/, " (");

  // Large deletes: rm with -r and -f (split or joined), find -delete. Allowed only inside temp directories.
  if (bin === "rm" || bin === "find") {
    const letters = shortLetters(args);
    const recursive = /[rR]/.test(letters) || args.includes("--recursive");
    const force = /f/.test(letters) || args.includes("--force");
    const targets = rmTargets(bin, args);
    if ((bin === "find" && args.includes("-delete")) || (recursive && force)) {
      const scratch = (t) => {
        const abs = absPath(t, ctx);
        const inProject = abs === ctx.root || abs.startsWith(`${ctx.root}/`);
        return !/[*?$]/.test(t) && underTmp(abs) && !inProject;
      };
      if (!targets.length || !targets.every(scratch)) return `${bin === "rm" ? "rm -rf" : "find -delete"} outside a temp directory is a large delete (needs a person)`;
    }
    if (targets.some((t) => isProtected(t, ctx))) return `${bin} deletes a protected path`;
    if ((recursive || bin === "find") && targets.some((t) => holdsProtected(t, ctx))) return `${bin} deletes a folder that holds protected paths`;
    return null;
  }
  // Commands that write their operands.
  if (["tee", "mv", "truncate", "touch", "chmod", "chown", "unlink", "shred", "rmdir"].includes(bin)) {
    if (operands(args).some((a) => isProtected(a, ctx))) return `${bin} writes a protected path`;
    if (["mv", "rmdir"].includes(bin) && operands(args).slice(0, bin === "mv" ? -1 : undefined).some((a) => holdsProtected(a, ctx))) return `${bin} moves or removes a folder that holds protected paths`;
    return null;
  }
  if (["cp", "install", "ln", "rsync"].includes(bin)) {
    const ti = args.findIndex((a) => a === "-t" || a === "--target-directory");
    const dest = ti >= 0 ? args[ti + 1] : operands(args).at(-1);
    if (dest && isProtected(dest, ctx)) return `${bin} writes a protected path`;
    return null;
  }
  if (bin === "dd") {
    const of = args.find((a) => a.startsWith("of="));
    if (of && isProtected(of.slice(3), ctx)) return "dd writes a protected path";
    return null;
  }
  if (["sed", "perl", "ruby"].includes(bin)) {
    const inPlace = args.some((a) => a === "--in-place" || a.startsWith("--in-place=") || /^-[a-zA-Z]*i/.test(a));
    if (inPlace && operands(args).some((a) => isProtected(a, ctx))) return `${bin} -i writes a protected path`;
    return null;
  }
  return null;
}

// Returns a reason string when the command must be blocked, else null.
export function checkBash(command, ctx, depth = 0) {
  if (depth > 4) return "command nesting is too deep to check";
  const segs = parse(command);
  for (const inner of segs.subs) {
    const r = checkBash(inner, ctx, depth + 1);
    if (r) return r;
  }
  let local = { ...ctx };
  for (const seg of segs) {
    for (const target of seg.redirs) {
      if (isProtected(target, local)) return `redirect writes a protected path (${target})`;
    }
    const [first, second] = seg.words;
    if ((first === "cd" || first === "pushd") && second && !second.startsWith("-")) {
      local = { ...local, cwd: absPath(second, local) };
      continue;
    }
    const r = checkSegment(seg.words, { ...local, inputs: seg.inputs }, depth);
    if (r) return r;
  }
  return null;
}

const PATH_FIELDS = ["file_path", "notebook_path", "relative_path", "path"];
const WRITE_TOOL = /write|edit|replace|insert|create|delete|rename|move|patch|remove/i;

export function decide(input, ctx) {
  const name = input.tool_name ?? "";
  const ti = input.tool_input ?? {};
  if (name === "Bash") return checkBash(ti.command ?? "", ctx);
  const fileTool = ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(name) || (name.startsWith("mcp__") && WRITE_TOOL.test(name.split("__").pop()));
  if (!fileTool) return null;
  const paths = [...PATH_FIELDS.map((f) => ti[f]), ...(Array.isArray(ti.paths) ? ti.paths : [])].filter((p) => typeof p === "string");
  // MCP tools take paths relative to the project root, so resolve them there.
  const base = name.startsWith("mcp__") ? { ...ctx, cwd: ctx.root } : ctx;
  const hit = paths.find((p) => isProtected(p, base));
  return hit ? `${name} writes a protected path (${hit})` : null;
}

export function contextFor(input) {
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  return { root, cwd: input.cwd || root, cfg: readConfig(root) };
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

// Fails closed: unreadable input or a guard error blocks the call, so a broken guard is noticed instead of silently allowing.
if (isMain) {
  let reason;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    reason = decide(input, contextFor(input));
  } catch (e) {
    reason = `guard could not check this call (${e.message}); blocked to be safe`;
  }
  if (reason) {
    process.stderr.write(`agent-flow guard blocked: ${reason}. Protected paths, merges and deploys are changed by a person through review.\n`);
    process.exit(2);
  }
  process.exit(0);
}
