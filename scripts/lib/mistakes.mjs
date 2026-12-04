// Mistake log for self-correct: one JSON line per mistake in the main checkout's .pmaster/mistakes.jsonl
// (worktrees share it through the git common dir). verify writes agent lines; pmx-run writes user and judge lines;
// pmx-correct reads `due` and resolves lines. The file is gitignored and unprotected (self-correct intent).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { git, showAt, toTop } from "./verify/git.mjs";
import { parse } from "./verify/acceptance.mjs";
import { inProgress, readTasks } from "./verify/tasks.mjs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

export const DEFAULTS = { threshold: 2, userThreshold: 1, autoApply: true };

export function mainCheckout(cwd) {
  const r = git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return r.ok ? path.dirname(r.out) : null;
}

export const logFile = (cwd) => {
  const main = mainCheckout(cwd);
  return main ? path.join(main, ".pmaster", "mistakes.jsonl") : null;
};

// selfCorrect from the project's workflow.config.json, then the repository top's, then defaults.
export function config(root) {
  const top = git(root, ["rev-parse", "--show-toplevel"]).out || root;
  for (const dir of [root, top]) {
    try {
      const c = JSON.parse(readFileSync(path.join(dir, "workflow.config.json"), "utf8")).selfCorrect;
      if (c && typeof c === "object") return { ...DEFAULTS, ...c };
    } catch {}
  }
  return { ...DEFAULTS };
}

export function read(file) {
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return []; // a hand-broken line is skipped, not fatal
    }
  });
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Read-modify-write under a mkdir lock, then write a temp file and rename it, so parallel worktrees never lose a line.
export function update(file, fn) {
  mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  for (let i = 0; ; i++) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      try {
        // A write takes milliseconds: a lock older than 10s was left by a crashed process. Wait up to ~15s.
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmSync(lock, { recursive: true, force: true });
      } catch {}
      if (i > 1500) throw new Error(`mistakes: could not lock ${lock}`);
      sleep(10);
    }
  }
  try {
    const rows = read(file);
    const out = fn(rows);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
    renameSync(tmp, file);
    return out;
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

export const newId = () => `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// The task a verify run belongs to (SC3): exactly one In Progress task, or the one matching --feature.
export function taskKey(rootRel, tasks, feature) {
  const open = inProgress(tasks).filter((t) => !feature || t.feature === feature);
  if (open.length !== 1) return { key: null, count: open.length };
  return { key: `${rootRel || "."}#${open[0].id}`, count: 1 };
}

// Recording happens only on a named branch outside CI: judge and CI worktrees are detached or in Actions.
export function recordable(top, env = process.env) {
  if (env.GITHUB_ACTIONS) return false;
  return git(top, ["symbolic-ref", "-q", "HEAD"]).ok;
}

const ids = (text) => {
  const { doc } = parse(text ?? "");
  return new Set(Array.isArray(doc?.items) ? doc.items.map((i) => i?.id) : []);
};

// Red phase (SC5): criteria and failing tests are still being written, so their failures are expected.
// A new item not yet committed, or HEAD is the commit that added it and nothing outside product/ and TASKS.md changed.
export function redPhase({ top, rootRel, root, items }) {
  if (!items.length) return false;
  const prefix = rootRel ? `${rootRel}/` : "";
  for (const { rel, item } of items) {
    if (!ids(showAt(top, "HEAD", toTop(rootRel, rel))).has(item.id)) return true;
  }
  const addedAtHead = items.some(({ rel, item }) => !ids(showAt(top, "HEAD~1", toTop(rootRel, rel))).has(item.id));
  if (!addedAtHead) return false;
  const dirty = git(top, ["status", "--porcelain", "--untracked-files=all", "--", rootRel || "."]).out
    .split("\n").filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ""))
    .filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
  return dirty.every((f) => f.startsWith("product/") || f === "TASKS.md");
}

// Add or update the (task, class) line. Same task + same class is one mistake however often it repeats.
export function upsert(rows, entry) {
  const found = rows.find((r) => r.task === entry.task && r.class === entry.class && r.status === "open");
  if (found) {
    for (const o of entry.origin) if (!found.origin.includes(o)) found.origin.push(o);
    if (entry.stop) found.stop = true;
    found.lastAt = entry.at;
    found.commit = entry.commit ?? found.commit;
    if (entry.files?.length) found.files = entry.files;
    return { id: found.id, created: false };
  }
  const row = { id: newId(), status: "open", cause: "", files: [], stop: false, ...entry };
  rows.push(row);
  return { id: row.id, created: true };
}

// verify's hook: failures of this run as agent mistakes. Returns [{ id, created }].
// One failing test shows up as a check row and as the acceptance row that runs it: keep the check row only.
export function dropEchoes(failures) {
  const checks = new Set(failures.filter((f) => f.signature.startsWith("check ")).map((f) => f.symptom));
  return failures.filter((f) => !(f.signature.startsWith("acceptance ") && f.symptom && checks.has(f.symptom)));
}

export function recordVerify({ file, task, root, commit, failures, stopSigs, files, at }) {
  return update(file, (rows) => dropEchoes(failures).map((f) =>
    upsert(rows, {
      at, source: "agent", origin: stopSigs.has(f.signature) ? ["verify", "stop"] : ["verify"],
      class: f.signature, symptom: (f.symptom ?? "").slice(0, 300), files: files.slice(0, 20),
      task, root, commit, stop: stopSigs.has(f.signature),
    })));
}

// Groups ready for pmx-correct (SC7): agent classes seen in threshold distinct tasks of one root;
// user rules once their class count reaches userThreshold.
export function due(rows, cfg, root) {
  const open = rows.filter((r) => r.status === "open" && (!root || r.root === root));
  const groups = new Map();
  for (const r of open) {
    if (r.source === "user" && r.scope !== "rule") continue;
    const k = `${r.source}\u0000${r.root}\u0000${r.class}`;
    if (!groups.has(k)) groups.set(k, { source: r.source, root: r.root, class: r.class, tasks: new Set(), ids: [], stop: false });
    const g = groups.get(k);
    g.tasks.add(r.task);
    g.ids.push(r.id);
    g.stop ||= r.stop;
  }
  return [...groups.values()]
    .filter((g) => (g.source === "user" ? g.ids.length >= cfg.userThreshold : g.tasks.size >= cfg.threshold))
    .map((g) => ({ ...g, tasks: [...g.tasks] }));
}

// CLI: scripts/mistakes add | note | due | resolve | list. Run from the project (or pass --root).
const STATUSES = ["open", "resolved", "already-enforced", "proposed", "task-only"];
const SCOPES = ["task", "rule", "candidate", "style"];

export function cli(argv, cwd = process.cwd(), now = new Date().toISOString()) {
  const { values: v, positionals: [cmd, ...rest] } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      root: { type: "string" }, source: { type: "string" }, origin: { type: "string" }, class: { type: "string" },
      rule: { type: "string" }, symptom: { type: "string" }, scope: { type: "string" }, task: { type: "string" },
      cause: { type: "string" }, files: { type: "string" }, status: { type: "string" }, by: { type: "string" },
      proposal: { type: "string" }, json: { type: "boolean", default: false }, open: { type: "boolean", default: false },
    },
  });
  const root = path.resolve(cwd, v.root ?? ".");
  const top = git(root, ["rev-parse", "--show-toplevel"]).out;
  if (!top) return { code: 2, out: `mistakes: ${root} is not inside a git repository.` };
  const rootRel = path.relative(top, root).split(path.sep).join("/") || ".";
  const file = logFile(top);
  const usage = "usage: scripts/mistakes add --source user --rule \"<words>\" --scope task|rule|candidate|style | add --origin judge --class \"<signature>\" | note <id> --cause \"…\" | due [--json] | resolve <id…> --status <s> --by \"…\" | list [--open]";

  if (cmd === "add") {
    const user = v.source === "user";
    const cls = user ? v.rule : v.class;
    if (!cls) return { code: 2, out: `mistakes: add needs ${user ? "--rule" : "--class"}.\n${usage}` };
    if (user && !SCOPES.includes(v.scope)) return { code: 2, out: `mistakes: --scope must be one of ${SCOPES.join(", ")}.` };
    let task = v.task ?? taskKey(rootRel === "." ? "" : rootRel, readTasks(root), undefined).key;
    // A judge failure comes after the task moved to Completed: without --task it would land on a shared "#none" key.
    if (!task && !user) return { code: 2, out: `mistakes: no single In Progress task in ${rootRel}; pass --task ${rootRel}#<task id>.` };
    task ??= `${rootRel}#none`;
    const entry = { at: now, source: user ? "user" : "agent", origin: [v.origin ?? (user ? "user" : "judge")], class: cls,
      symptom: (v.symptom ?? cls).slice(0, 300), task, root: rootRel, commit: git(top, ["rev-parse", "HEAD"]).out,
      files: v.files ? v.files.split(",") : [] };
    if (user) {
      entry.scope = v.scope;
      if (v.scope === "task") entry.status = "task-only";
    }
    const r = update(file, (rows) => upsert(rows, entry));
    return { code: 0, out: `${r.created ? "recorded" : "already recorded"} ${r.id}` };
  }
  if (cmd === "note" || cmd === "resolve") {
    if (!rest.length) return { code: 2, out: usage };
    if (cmd === "note" && !v.cause) return { code: 2, out: "mistakes: note needs --cause." };
    if (cmd === "resolve" && (!STATUSES.includes(v.status) || v.status === "open")) return { code: 2, out: `mistakes: --status must be one of ${STATUSES.slice(1).join(", ")}.` };
    const missing = update(file, (rows) => rest.filter((id) => {
      const row = rows.find((r) => r.id === id);
      if (!row) return true;
      if (cmd === "note") {
        row.cause = v.cause;
        if (v.files) row.files = v.files.split(",");
      } else Object.assign(row, { status: v.status, by: v.by ?? row.by ?? "", proposal: v.proposal ?? row.proposal, resolvedAt: now });
      return false;
    }));
    return missing.length ? { code: 1, out: `mistakes: no such id: ${missing.join(", ")}` } : { code: 0, out: `${cmd === "note" ? "noted" : v.status} ${rest.join(" ")}` };
  }
  if (cmd === "due") {
    const groups = due(read(file), config(root), rootRel);
    if (v.json) return { code: 0, out: JSON.stringify(groups, null, 2) };
    return { code: 0, out: groups.length ? groups.map((g) => `${g.source} ${g.class} (tasks ${g.tasks.join(", ")}; ids ${g.ids.join(" ")})`).join("\n") : "nothing due" };
  }
  if (cmd === "list") {
    const rows = read(file).filter((r) => r.root === rootRel && (!v.open || r.status === "open"));
    return { code: 0, out: v.json ? JSON.stringify(rows, null, 2) : rows.map((r) => `${r.id} ${r.status} ${r.task} ${r.class}${r.cause ? ` — ${r.cause}` : ""}`).join("\n") || "no mistakes" };
  }
  return { code: 2, out: usage };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let r;
  try {
    r = cli(process.argv.slice(2));
  } catch (e) {
    r = { code: 2, out: `mistakes: ${e.message}` };
  }
  (r.code === 0 ? console.log : console.error)(r.out);
  process.exit(r.code);
}
