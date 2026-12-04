// acceptance.json: criteria only (id, description, steps, verify). Results live in .pmaster/evidence, never here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const FEATURES_DIR = "product/features";
const TOP_KEYS = ["feature", "kind", "items"];
const ITEM_KEYS = ["id", "description", "steps", "verify"];
const ID = /^[a-z0-9][a-z0-9-]*$/;

export function acceptanceFiles(root) {
  const dir = path.join(root, FEATURES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(path.join(dir, e.name, "acceptance.json")))
    .map((e) => ({ feature: e.name, rel: `${FEATURES_DIR}/${e.name}/acceptance.json` }));
}

const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";

function extraKeyError(where, key) {
  if (key === "passes" || key === "status" || key === "result") {
    return `${where}: "${key}" is not allowed. acceptance.json holds criteria only; results are written to .pmaster/evidence/<feature>/<run>/result.json.`;
  }
  return `${where}: unknown key "${key}". Allowed: ${where.includes("items[") ? ITEM_KEYS.join(", ") : TOP_KEYS.join(", ")}.`;
}

// Returns a list of errors; empty means valid.
export function validate(doc, feature, rel) {
  const errors = [];
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return [`${rel}: must be a JSON object with "feature" and "items".`];
  for (const k of Object.keys(doc)) if (!TOP_KEYS.includes(k)) errors.push(extraKeyError(rel, k));
  if (doc.feature !== feature) errors.push(`${rel}: "feature" must be "${feature}" (the folder name).`);
  // A bug fix may stand alone with its reproduction item (agent-flow AF7); a feature lists 3 to 10 core behaviors.
  if (doc.kind !== undefined && doc.kind !== "feature" && doc.kind !== "bug") errors.push(`${rel}: "kind" must be "feature" or "bug".`);
  const min = doc.kind === "bug" ? 1 : 3;
  if (!Array.isArray(doc.items) || doc.items.length < min || doc.items.length > 10) {
    errors.push(`${rel}: "items" must list ${min} to 10 ${doc.kind === "bug" ? "items (the reproduction first)" : "core behaviors"} (found ${Array.isArray(doc.items) ? doc.items.length : "none"}).`);
    return errors;
  }
  const seen = new Set();
  doc.items.forEach((item, i) => {
    const where = `${rel} items[${i}]`;
    if (typeof item !== "object" || item === null) return errors.push(`${where}: must be an object.`);
    for (const k of Object.keys(item)) if (!ITEM_KEYS.includes(k)) errors.push(extraKeyError(where, k));
    if (!ID.test(item.id ?? "")) errors.push(`${where}: "id" must match ${ID} (lowercase, digits, dashes).`);
    else if (seen.has(item.id)) errors.push(`${where}: duplicate id "${item.id}".`);
    seen.add(item.id);
    if (!nonEmpty(item.description)) errors.push(`${where}: "description" is required.`);
    if (!Array.isArray(item.steps) || item.steps.length === 0 || !item.steps.every(nonEmpty)) errors.push(`${where}: "steps" must be a non-empty list of strings.`);
    if (!nonEmpty(item.verify)) errors.push(`${where}: "verify" must be a shell command that exits 0 only when the behavior works.`);
  });
  return errors;
}

export function parse(text) {
  try {
    return { doc: JSON.parse(text) };
  } catch (e) {
    return { error: e.message };
  }
}

export function loadAll(root) {
  return acceptanceFiles(root).map(({ feature, rel }) => {
    const { doc, error } = parse(readFileSync(path.join(root, rel), "utf8"));
    const errors = error ? [`${rel}: invalid JSON (${error}).`] : validate(doc, feature, rel);
    return { feature, rel, items: errors.length ? [] : doc.items, errors };
  });
}
