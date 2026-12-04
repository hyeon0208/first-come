#!/usr/bin/env node
// Compares framework versions declared in build files with the baseline line of the matching reference stack
// (docs/reference-code/<area>/<stack>/[CONTEXT]_guidelines.md), down to major.minor (Java: major).
// Usage: node scripts/check-versions.mjs [root]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { backendGradleVersions, gradleVersions } from "./lib/gradle-versions.mjs";

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, ".."));
const REF = "docs/reference-code";
if (!existsSync(path.join(root, REF))) process.exit(0);

const ITEMS = {
  "backend/spring-boot": ["Spring Boot", "Kotlin", "Java"],
  "frontend/react-vite": ["React", "Vite"],
  "frontend/nextjs": ["Next.js", "React"],
};
const NPM_NAME = { React: "react", Vite: "vite", "Next.js": "next" };
const LINE = /^- 기준 버전: (.+) \(확인 \d{4}-\d{2}-\d{2}, 출처 https?:\/\/\S.*\)$/m;

const errors = [];
const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const has = (rel) => existsSync(path.join(root, rel));

function npmStack(pkgRel) {
  try {
    const pkg = JSON.parse(read(pkgRel));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return { deps, stack: deps.next ? "frontend/nextjs" : "frontend/react-vite" };
  } catch {
    errors.push(`${pkgRel} is not valid JSON. Fix it so its versions can be read.`);
    return null;
  }
}

const pairs = [];
if (has("backend/build.gradle.kts")) pairs.push({ file: "backend/build.gradle.kts", stack: "backend/spring-boot", project: true });
if (has("frontend/package.json")) pairs.push({ file: "frontend/package.json", project: true });
if (has("templates")) {
  for (const area of readdirSync(path.join(root, "templates"), { withFileTypes: true })) {
    if (!area.isDirectory()) continue;
    for (const stack of readdirSync(path.join(root, "templates", area.name), { withFileTypes: true })) {
      if (!stack.isDirectory()) continue;
      const dir = `templates/${area.name}/${stack.name}`;
      if (has(`${dir}/package.json`)) pairs.push({ file: `${dir}/package.json`, stack: `${area.name}/${stack.name}` });
      else if (has(`${dir}/build.gradle.kts`)) pairs.push({ file: `${dir}/build.gradle.kts`, stack: `${area.name}/${stack.name}` });
    }
  }
}

let config = {};
try {
  config = has("workflow.config.json") ? JSON.parse(read("workflow.config.json")) : {};
} catch (e) {
  errors.push(`workflow.config.json is not valid JSON (${e.message}), so its stack cannot be compared.`);
}

for (const pair of pairs) {
  let declared;
  let source = {}, lookedIn = pair.file;
  if (pair.file === "backend/build.gradle.kts") {
    const g = backendGradleVersions(root);
    for (const c of g.conflicts) errors.push(`${c.file} declares Spring Boot ${c.plugin} in plugins and ${c.bom} in the BOM. Make them the same.`);
    ({ values: declared, source } = g);
    lookedIn = g.files.join(" or ");
  } else if (pair.file.endsWith(".kts")) {
    const g = gradleVersions(read(pair.file));
    if (g.conflict) errors.push(`${pair.file} declares Spring Boot ${g.conflict[0]} in plugins and ${g.conflict[1]} in the BOM. Make them the same.`);
    declared = g.values;
  }
  else {
    const r = npmStack(pair.file);
    if (!r) continue;
    pair.stack ??= r.stack;
    declared = Object.fromEntries(Object.entries(NPM_NAME).map(([name, pkg]) => [name, r.deps[pkg]]));
  }
  const [area, stackName] = pair.stack.split("/");
  // The configured stack describes the project itself; templates/<area>/<stack> are other stacks on purpose.
  const configured = pair.project ? config.stack?.[area] : undefined;
  if (configured && configured !== stackName) {
    errors.push(`workflow.config.json says stack.${area} "${configured}" but ${pair.file} is ${pair.stack}. Make them match.`);
    continue;
  }
  const refDir = `${REF}/${pair.stack}`;
  const guideRel = `${refDir}/[CONTEXT]_guidelines.md`;
  if (!has(refDir)) {
    errors.push(`${pair.file}: no reference for ${pair.stack}. Add ${guideRel} with a baseline line.`);
    continue;
  }
  const items = ITEMS[pair.stack];
  const m = has(guideRel) ? LINE.exec(read(guideRel)) : null;
  const baseline = new Map((m?.[1] ?? "").split(",").map((s) => /^\s*(.+?) (\d+(?:\.\d+)*)\s*$/.exec(s)).filter(Boolean).map((x) => [x[1], x[2]]));
  const missing = (items ?? []).filter((i) => !baseline.has(i));
  if (!m || !items || missing.length) {
    errors.push(`${guideRel} has no readable baseline line${missing.length ? ` (missing ${missing.join(", ")})` : ""}. Add \`- 기준 버전: ${(items ?? ["<name>"]).map((i) => `${i} <x.y>`).join(", ")} (확인 YYYY-MM-DD, 출처 <URL>)\`.`);
    continue;
  }
  for (const name of items) {
    const raw = declared[name];
    if (raw === undefined) {
      errors.push(`cannot find ${name} in ${lookedIn}. Declare it with a literal version so it can be compared with ${guideRel}.`);
      continue;
    }
    const v = /^[\^~>=<v\s]*(\d+)\.(\d+)/.exec(raw);
    if (!/\d/.test(raw)) {
      errors.push(`${pair.file}: ${name} version "${raw}" is not a number. Pin a numeric version so it can be compared with ${guideRel}.`);
      continue;
    }
    if (name !== "Java" && (!v || raw.includes("||") || /\.[xX*]/.test(raw))) {
      errors.push(`${pair.file}: ${name} version "${raw}" is not a single major.minor. Use a form like ^19.2.0 so it can be compared with ${guideRel}.`);
      continue;
    }
    const want = baseline.get(name).split(".");
    const got = name === "Java" ? /\d+/.exec(raw)[0] : `${v[1]}.${v[2]}`;
    const wantCut = name === "Java" ? want[0] : `${want[0]}.${want[1] ?? "0"}`;
    if (got !== wantCut) {
      errors.push(`${source[name] ?? pair.file} declares ${name} ${got} but ${refDir} says ${name} ${wantCut}. Fix the build file to the baseline version. To raise the baseline, get human approval first (new library or cost decision), then update the baseline line.`);
    }
  }
}

for (const e of errors) console.error(e);
process.exit(errors.length ? 1 : 0);
