// Base checks built by the checks feature. Locally only the changed folders run; --all (CI) runs everything.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { hasCommand, runWithRetry } from "./run.mjs";

const SCRIPTS_DIR = path.join(import.meta.dirname, "..", "..");

function readPackage(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    return { __invalid: true };
  }
}
const rootScripts = (root) => readPackage(root).scripts ?? {};

// A package with dependencies but no node_modules cannot run its scripts yet.
function needsInstall(dir) {
  const pkg = readPackage(dir);
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length;
  return deps > 0 && !existsSync(path.join(dir, "node_modules"));
}

function tfDirs(root) {
  const dirs = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === ".terraform" || e.name === "node_modules" || e.name === ".git" || e.name === ".pmaster") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".tf")) dirs.add(dir);
    }
  };
  walk(root);
  return [...dirs];
}

// Extra stack skeletons: templates/<area>/<stack>.
function templateDirs(root) {
  const base = path.join(root, "templates");
  if (!existsSync(base)) return [];
  const sub = (d) => readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  return sub(base).flatMap((area) => sub(path.join(base, area)).map((stack) => `templates/${area}/${stack}`));
}

// A configured check runs when a changed path is under one of its folders ("dir/") or equals one of its paths.
const matches = (c, changed) => changed.some((f) => c.paths.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)));

// changed: paths relative to the target root; config: workflow.config.json. Returns the checks to run.
export function selectChecks({ root, changed, all, mergeBase, head, config = {} }) {
  const has = (dir) => existsSync(path.join(root, dir));
  const backendChanged = all || changed.some((f) => f.startsWith("backend/"));
  const frontendChanged = all || changed.some((f) => f.startsWith("frontend/"));
  const otherChanged = all || changed.some((f) => !f.startsWith("backend/") && !f.startsWith("frontend/"));
  const tfChanged = all || changed.some((f) => f.endsWith(".tf"));
  const checks = [];

  if (Array.isArray(config?.checks)) {
    // pmx-adopt P5: an existing project names its own test and check commands.
    for (const c of config.checks) {
      if (!all && !matches(c, changed)) continue;
      const needs = c.needs ?? [];
      checks.push({ name: c.name, cwd: c.cwd, cmd: c.command, needs, nodeModules: needs.includes("npm") ? c.cwd : undefined });
    }
  } else {
    if (backendChanged && has("backend/gradlew")) {
      checks.push({ name: "backend-test", cwd: "backend", cmd: "./gradlew test --no-daemon", needs: ["java"] });
    }
    if (frontendChanged && has("frontend/package.json")) {
      checks.push({ name: "frontend-check", cwd: "frontend", cmd: "npm run check", needs: ["npm"], nodeModules: "frontend" });
    } else if (backendChanged && has("frontend/package.json")) {
      // API contract: a backend change can make the generated frontend types stale.
      checks.push({ name: "frontend-check-api", cwd: "frontend", cmd: "npm run check:api", needs: ["npm"], nodeModules: "frontend" });
    }
  }
  if (otherChanged) {
    if (existsSync(path.join(root, "package.json")) && readPackage(root).__invalid) {
      // Unreadable scripts must not silently skip the root checks.
      checks.push({ name: "root-package-json", cwd: ".", cmd: "node -e \"JSON.parse(require('fs').readFileSync('package.json','utf8'))\"", needs: ["node"] });
    }
    const scripts = rootScripts(root);
    for (const s of ["test:scripts", "check:config", "check:docs"]) {
      if (scripts[s]) checks.push({ name: `root-${s.replace(":", "-")}`, cwd: ".", cmd: `npm run ${s}`, needs: ["npm"], nodeModules: "." });
    }
  }
  // Reference baselines: build files and stack baseline lines are compared whenever either changes.
  const versionFile = (f) => f === "backend/build.gradle.kts" || f === "build.gradle.kts" || f === "frontend/package.json" || f === "workflow.config.json"
    || /^templates\/[^/]+\/[^/]+\/(package\.json|build\.gradle\.kts)$/.test(f)
    || /^docs\/reference-code\/[^/]+\/[^/]+\/\[CONTEXT\]_guidelines\.md$/.test(f);
  if (has("docs/reference-code") && (all || changed.some(versionFile))) {
    checks.push({ name: "reference-versions", cwd: ".", cmd: `node "${path.join(SCRIPTS_DIR, "check-versions.mjs")}" .`, needs: ["node"] });
  }
  for (const dir of templateDirs(root)) {
    if ((all || changed.some((f) => f.startsWith(`${dir}/`))) && has(`${dir}/package.json`)) {
      checks.push({ name: dir.replaceAll("/", "-").replace(/^templates/, "template") + "-check", cwd: dir, cmd: "npm run check", needs: ["npm"], nodeModules: dir });
    }
  }
  if (tfChanged) {
    for (const dir of tfDirs(root)) {
      const rel = path.relative(root, dir) || ".";
      checks.push({
        name: `terraform-${rel.replaceAll("/", "-")}`,
        cwd: rel,
        cmd: "terraform fmt -check && terraform init -backend=false -input=false && terraform validate",
        needs: ["terraform"],
      });
    }
  }
  if (mergeBase !== head) {
    checks.push({
      name: "secrets",
      cwd: ".",
      cmd: `"${path.join(SCRIPTS_DIR, "check-secrets")}" range ${mergeBase}..HEAD`,
      needs: ["gitleaks"],
    });
  }
  return checks;
}

export function runCheck(check, root, logPath) {
  const missing = check.needs.filter((n) => !hasCommand(n));
  const base = { name: check.name, command: `cd ${check.cwd} && ${check.cmd}`, log: logPath };
  if (missing.length) {
    return { ...base, status: "inconclusive", reason: `missing ${missing.join(", ")}. Run scripts/doctor for install steps.` };
  }
  if (check.nodeModules && needsInstall(path.join(root, check.nodeModules))) {
    return { ...base, status: "inconclusive", reason: `no node_modules in ${check.nodeModules}. Run npm ci there.` };
  }
  const r = runWithRetry(check.cmd, path.join(root, check.cwd), logPath, 1200);
  const reason = r.status === "inconclusive" ? "a tool is missing or the wrong version. Run scripts/doctor." : undefined;
  return { ...base, status: r.status, exitCode: r.exitCode, attempts: r.attempts, output: r.output, reason };
}
