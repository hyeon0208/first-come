// Validates workflow.config.json (or the given path) against workflow.schema.json.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = process.argv[2] ?? join(root, "workflow.config.json");
const schema = JSON.parse(readFileSync(join(root, "workflow.schema.json"), "utf8"));

let config;
try {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} catch (e) {
  console.error(`${configPath}: ${e.message}`);
  process.exit(1);
}

const validate = new Ajv2020({ allErrors: true }).compile(schema);
if (!validate(config)) {
  for (const err of validate.errors) {
    const key = err.params.additionalProperty ?? err.instancePath.slice(1);
    console.error(`${configPath}: ${key || "(root)"} ${err.message}`);
  }
  process.exit(1);
}
console.log(`${configPath}: ok`);
