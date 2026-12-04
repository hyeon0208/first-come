#!/usr/bin/env node
// Compares each translation <name>.<lang>.md with its English base <name>.md:
// same heading levels in the same order, and an `<!-- updated: YYYY-MM-DD -->` date not older than the base.
// Also: every skill named in the SKILLS.md table has .claude/skills/<name>/SKILL.md, and every path on a
// `- 본보기:` line of docs/reference-code/**/*.md exists (pmx-adopt: references point at existing code).
// Usage: node scripts/check-docs.mjs [root]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, ".."));
const BASES = ["README.md", "docs/how-it-works.md"];
const LANG = /^[a-z]{2}(-[A-Z]{2})?$/;

function headings(text) {
  const out = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    const m = !fenced && /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) out.push({ level: m[1].length, text: line.trim() });
  }
  return out;
}

const updated = (text) => /<!--\s*updated:\s*(\d{4}-\d{2}-\d{2})\s*-->/.exec(text)?.[1];

const errors = [];
for (const base of BASES) {
  const basePath = path.join(root, base);
  if (!existsSync(basePath)) continue;
  const dir = path.dirname(basePath);
  const stem = path.basename(base, ".md");
  const baseText = readFileSync(basePath, "utf8");
  const baseHeads = headings(baseText);
  const baseDate = updated(baseText);
  const fix = `Make its headings match ${base} (same levels, same order), then set its <!-- updated: YYYY-MM-DD --> line.`;

  for (const file of readdirSync(dir)) {
    const m = new RegExp(`^${stem}\\.([^.]+)\\.md$`).exec(file);
    if (!m || !LANG.test(m[1])) continue;
    const rel = path.relative(root, path.join(dir, file));
    const text = readFileSync(path.join(dir, file), "utf8");
    const heads = headings(text);
    const n = Math.max(heads.length, baseHeads.length);
    for (let i = 0; i < n; i++) {
      const a = baseHeads[i], b = heads[i];
      if (a?.level === b?.level) continue;
      const got = b ? `"${b.text}" (level ${b.level})` : "missing";
      const want = a ? `level ${a.level} like "${a.text}"` : "no heading";
      errors.push(`${rel}: heading ${i + 1} is ${got} but ${base} has ${want}. ${fix}`);
      break;
    }
    const date = updated(text);
    if (!date) errors.push(`${rel}: no <!-- updated: YYYY-MM-DD --> line. Add it under the title.`);
    else if (baseDate && date < baseDate)
      errors.push(`${rel}: updated ${date} is older than ${base} (${baseDate}). Bring the translation up to date, then set the date.`);
  }
}

const skillsPath = path.join(root, "SKILLS.md");
if (existsSync(skillsPath)) {
  for (const line of readFileSync(skillsPath, "utf8").split("\n")) {
    const cells = line.split("|").slice(1, -1);
    if (cells.length < 2) continue;
    for (const m of cells.at(-1).matchAll(/`([a-z0-9-]+)`/g)) {
      if (!existsSync(path.join(root, ".claude", "skills", m[1], "SKILL.md")))
        errors.push(`SKILLS.md: skill ${m[1]} has no .claude/skills/${m[1]}/SKILL.md. Add the skill or remove its row.`);
    }
  }
}

const refRoot = path.join(root, "docs", "reference-code");
const mdFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? mdFiles(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : []);
if (existsSync(refRoot)) {
  for (const file of mdFiles(refRoot)) {
    const rel = path.relative(root, file);
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!/^\s*- 본보기:/.test(line)) continue;
      for (const m of line.matchAll(/`([^`]+)`/g)) {
        if (m[1].startsWith("/") || /(^|\/)\.\.(\/|$)/.test(m[1]))
          errors.push(`${rel}: example ${m[1]} must be a path inside the project, relative to its root.`);
        else if (!existsSync(path.join(root, m[1])))
          errors.push(`${rel}: example ${m[1]} does not exist. The code moved or was removed; Fix the reference to point at the current file.`);
      }
    }
  }
}

for (const e of errors) console.error(e);
process.exit(errors.length ? 1 : 0);
