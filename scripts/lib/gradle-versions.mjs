// Framework versions declared in Gradle Kotlin build files: Spring Boot (plugin or BOM), Kotlin plugin, Java toolchain.
// Shared by check-versions.mjs (reference-versions) and pmx-init --adopt (Java version for the CI file).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const GRADLE_ITEMS = ["Spring Boot", "Kotlin", "Java"];

// One build file's text -> { values: { item: version | undefined }, conflict: [plugin, bom] | null }.
export function gradleVersions(text) {
  const plugin = /id\("org\.springframework\.boot"\) version "([^"]+)"/.exec(text)?.[1];
  const bom = /spring-boot-dependencies:([^"]+)"/.exec(text)?.[1];
  let java = (/JavaLanguageVersion\.of\(\s*(\w+)\s*\)/.exec(text) ?? /jvmToolchain\(\s*(\w+)\s*\)/.exec(text))?.[1];
  if (java && !/^\d+$/.test(java)) java = new RegExp(`val ${java}(?:\\s*:\\s*Int)?\\s*=\\s*(\\d+)`).exec(text)?.[1];
  return {
    values: { "Spring Boot": plugin ?? bom, Kotlin: /kotlin\("jvm"\) version "([^"]+)"/.exec(text)?.[1], Java: java },
    conflict: plugin && bom && plugin !== bom ? [plugin, bom] : null,
  };
}

// The backend's versions, item by item: backend/build.gradle.kts first, then the root build.gradle.kts
// (a multi-project build declares plugins at the root with `apply false` and the toolchain in the module, pmx-adopt P11).
// Returns { files, values, source: { item: file }, conflicts: [{ file, plugin, bom }] }.
export function backendGradleVersions(root) {
  const files = ["backend/build.gradle.kts", "build.gradle.kts"].filter((f) => existsSync(path.join(root, f)));
  const values = {}, source = {}, conflicts = [];
  for (const file of files) {
    const r = gradleVersions(readFileSync(path.join(root, file), "utf8"));
    if (r.conflict) conflicts.push({ file, plugin: r.conflict[0], bom: r.conflict[1] });
    for (const item of GRADLE_ITEMS) {
      if (values[item] === undefined && r.values[item] !== undefined) {
        values[item] = r.values[item];
        source[item] = file;
      }
    }
  }
  return { files, values, source, conflicts };
}
