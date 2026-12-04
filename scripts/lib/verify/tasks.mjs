// TASKS.md: every task line needs a verify field; the In Progress section names the active task and its feature.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const TASK = /^\s*- \[[ xX]\] (T-\d+)\b/;

export function readTasks(root) {
  const file = path.join(root, "TASKS.md");
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, "utf8").split("\n");
  const tasks = [];
  let section = "";
  let fence = false;
  for (const line of lines) {
    if (line.startsWith("```")) fence = !fence;
    if (fence) continue; // the format example lives in a code block
    const h = line.match(/^##\s+(.*)/);
    if (h) section = h[1].trim();
    const m = line.match(TASK);
    if (!m) continue;
    tasks.push({
      id: m[1],
      section,
      open: /- \[ \]/.test(line),
      verify: line.match(/->\s*verify:\s*(.*?)\s*(?:->|$)/)?.[1] ?? "",
      feature: line.match(/->\s*feature:\s*([a-z0-9][a-z0-9-]*)/)?.[1] ?? null,
    });
  }
  return tasks;
}

export function inProgress(tasks) {
  // A ticked line still in In Progress counts: ticking it is not the same as passing verify.
  return (tasks ?? []).filter((t) => t.section === "In Progress");
}

export function checkVerifyFields(tasks) {
  if (tasks === null) return { status: "not-present", missingVerify: [] };
  const missing = tasks.filter((t) => !t.verify).map((t) => t.id);
  return {
    status: missing.length ? "fail" : "pass",
    missingVerify: missing,
    reason: missing.length ? `${missing.join(", ")} in TASKS.md has no verify field. Add "-> verify: <command or check>".` : undefined,
  };
}
