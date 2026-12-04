// Runs shell commands, tells tool problems apart from real failures, and retries once.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

// Output that means the environment is missing something, not that the code is wrong.
// verify reports these as INCONCLUSIVE and points to scripts/doctor; it never fixes the environment.
const TOOL_ERRORS = [
  /command not found/,
  /^(?:sh|bash|zsh)(?:: line \d+)?: .*: not found$/m,
  /will be installed/, // npx about to download a package that should come from node_modules
  // Only bare package names: a missing relative module (./Page) is code not written yet, which counts as red.
  /Cannot find (module|package) '(?![./])/,
  /Could not resolve '(?![./])/,
  /Cannot find a Java installation/,
  /No locally installed toolchains match/,
  /JAVA_HOME is (set to an invalid directory|not set)/,
  /Unable to locate a Java Runtime/,
  /Executable doesn't exist at .*playwright/i,
  /Cannot connect to the Docker daemon/,
  /gitleaks not found/,
];

export function isToolError(status, output) {
  return status === 127 || TOOL_ERRORS.some((re) => re.test(output));
}

export function hasCommand(name) {
  return spawnSync("sh", ["-c", `command -v ${name}`], { stdio: "ignore" }).status === 0;
}

export function sh(cmd, cwd, timeoutSec = 600) {
  const r = spawnSync("sh", ["-c", cmd], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutSec * 1000,
    env: { ...process.env, CI: process.env.CI ?? "" },
  });
  const timedOut = r.error?.code === "ETIMEDOUT";
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}${timedOut ? `\n[verify] timed out after ${timeoutSec}s\n` : ""}`;
  return { status: r.status ?? 1, output, timedOut };
}

// One attempt, plus one retry after a failure. Pass after a failure is "flaky" (INCONCLUSIVE, not a pass).
export function runWithRetry(cmd, cwd, logPath, timeoutSec) {
  const attempts = [];
  for (let i = 0; i < 2; i++) {
    const r = sh(cmd, cwd, timeoutSec);
    attempts.push(r);
    if (r.status === 0) break;
    if (isToolError(r.status, r.output)) break;
  }
  const log = attempts.map((a, i) => `### attempt ${i + 1}: exit ${a.status}\n$ ${cmd}\n${a.output}`).join("\n");
  writeFileSync(logPath, log);
  const last = attempts.at(-1);
  let status;
  if (last.status === 0) status = attempts.length === 1 ? "pass" : "flaky";
  else if (isToolError(last.status, last.output)) status = "inconclusive";
  else status = "fail";
  return { status, exitCode: last.status, attempts: attempts.length, output: last.output };
}

export function tail(text, lines = 15) {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}
