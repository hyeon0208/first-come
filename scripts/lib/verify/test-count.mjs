// Counts test declarations and skip markers in source, at the merge-base and in the working tree.
// A file with fewer tests or more skips than at the base fails verify. Tests generated in loops are not counted (same on both sides).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { filesAt, git, showAt, toTop } from "./git.mjs";

const IGNORED_DIRS = new Set(["node_modules", ".git", ".pmaster", "dist", "build", ".gradle", "eslint-fixtures", "fixtures"]);

const isKotlinTest = (f) => /(^|\/)src\/test\/kotlin\/.*\.kt$/.test(f);
const isJsTest = (f) => /\.test\.(ts|tsx|js|mjs)$/.test(f);
export const isTestFile = (f) => !f.split("/").some((part) => IGNORED_DIRS.has(part)) && (isKotlinTest(f) || isJsTest(f));

const count = (text, res) => res.reduce((n, re) => n + (text.match(re)?.length ?? 0), 0);
// Commented-out tests are not tests. Block comments, then line comments (not after ":" so URLs in strings survive).
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

// Kotest (all spec styles) and JUnit. Disabling: x-prefixed builders, enabled = false, enabledIf,
// a "!" name prefix, "f:" focus (runs only the focused test), @Ignored, @Disabled.
const KT_TESTS = [/(?<![\w.])(?:Then|then|test|should|it|expect|Expect|scenario|Scenario)\s*\(\s*"/g, /@Test\b/g];
const KT_SKIPS = [
  /(?<![\w.])x(?:given|Given|when|When|and|And|then|Then|test|context|Context|describe|Describe|it|should|expect|Expect|feature|Feature|scenario|Scenario)\s*\(/g,
  /\benabled\s*=\s*false\b/g,
  /\benabled(?:OrReason)?If\b/g,
  /\(\s*"(?:!|f:)/g,
  /@Ignored\b/g,
  /@Disabled\w*/g,
  /@EnabledIf\w*/g,
  /@EnabledOn\w*/g,
];
// vitest and node:test. Disabling: .skip/.todo/.only, x-prefixed builders, { skip: true | "reason" }.
// A { skip } variable is a runtime condition (for example a missing local tool) and is not counted.
const JS_TESTS = [/(?<![\w.$])(?:it|test)\s*\(/g];
const JS_SKIPS = [/(?<![\w.$])(?:it|test|describe)(?:\.concurrent)?\.(?:skip|todo|only|skipIf|runIf)\b/g, /(?<![\w.$])x(?:it|test|describe)\s*\(/g, /\{\s*skip\s*:\s*(?:true|["'`])/g];

export function measure(file, text) {
  const kt = isKotlinTest(file);
  text = stripComments(text);
  return { tests: count(text, kt ? KT_TESTS : JS_TESTS), skips: count(text, kt ? KT_SKIPS : JS_SKIPS) };
}

function walk(root, dir = "", out = []) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (IGNORED_DIRS.has(e.name)) continue;
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, rel, out);
    else if (isTestFile(rel)) out.push(rel);
  }
  return out;
}

export function compareTestCounts({ top, rootRel, root, mergeBase }) {
  const per = new Map();
  const add = (file, side, m) => {
    const row = per.get(file) ?? { file, base: { tests: 0, skips: 0 }, current: { tests: 0, skips: 0 } };
    row[side] = m;
    per.set(file, row);
  };
  const prefix = rootRel ? `${rootRel}/` : "";
  // A moved or renamed test file is compared under its new path, so a package rename is not a deletion.
  const renamed = new Map();
  for (const line of git(top, ["diff", "-M", "--name-status", mergeBase, "--", rootRel || "."]).out.split("\n")) {
    const [st, from, to] = line.split("\t");
    if (st?.startsWith("R") && from.startsWith(prefix) && to?.startsWith(prefix)) renamed.set(from.slice(prefix.length), to.slice(prefix.length));
  }
  for (const f of filesAt(top, mergeBase, rootRel)) {
    const rel = f.slice(prefix.length);
    if (isTestFile(rel)) add(renamed.get(rel) ?? rel, "base", measure(rel, showAt(top, mergeBase, toTop(rootRel, rel)) ?? ""));
  }
  for (const rel of walk(root)) add(rel, "current", measure(rel, readFileSync(path.join(root, rel), "utf8")));

  const rows = [...per.values()];
  const sum = (side, k) => rows.reduce((n, r) => n + r[side][k], 0);
  const result = {
    base: sum("base", "tests"),
    current: sum("current", "tests"),
    skipBase: sum("base", "skips"),
    skipCurrent: sum("current", "skips"),
    fewerTests: rows.filter((r) => r.current.tests < r.base.tests).map((r) => r.file),
    moreSkips: rows.filter((r) => r.current.skips > r.base.skips).map((r) => r.file),
  };
  // Compared per file: new tests elsewhere must not hide a deleted or disabled one.
  const detail = (files, side) => files.map((f) => `${f} ${per.get(f).base[side]} -> ${per.get(f).current[side]}`).join(", ");
  const reasons = [];
  if (result.fewerTests.length) {
    reasons.push(`fewer tests than the merge-base (${detail(result.fewerTests, "tests")}). Restore the tests, or ask a human to approve removing them.`);
  }
  if (result.moreSkips.length) {
    reasons.push(`more skipped or disabled tests than the merge-base (${detail(result.moreSkips, "skips")}). Make the test pass instead of skipping it.`);
  }
  return { ...result, status: reasons.length ? "fail" : "pass", reason: reasons.join(" ") || undefined };
}
