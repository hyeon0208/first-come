---
name: be-feat
description: Backend stage for backend/. Use when a task changes the Spring Boot backend (API, domain, persistence), from pmx-run or directly. Reads the reference code for the configured stack, implements, and passes ./gradlew test with the architecture rules and the OpenAPI contract.
---

# be-feat

Owns `backend/`. Also read `backend/AGENTS.md`.

1. **Reference first.** Stack = `stack.backend` in `workflow.config.json` (default `spring-boot`). Read `docs/reference-code/backend/<stack>/**/[CONTEXT]_guidelines.md` and follow the same structure and naming. Never use code from `[IGNORE]_deprecated.md`. Do not read other stacks' folders.
2. **Versions.** Build files must match the baseline line in the reference (`scripts/verify` check `reference-versions`). If they differ, change the build file to the baseline. Raising the baseline is a person's decision (new library or cost).
3. **Implement** the acceptance items' behavior. Tests: Kotest `BehaviorSpec` like the reference `testing` guide. In acceptance `verify` commands use the fully qualified spec name with `--tests`.
4. **API contract.** Only when `backend/openapi.json` exists (a project connected with `pmx-init --adopt` may have none): if an endpoint or DTO changed, regenerate it with `./gradlew test -PupdateOpenApi --no-daemon` and commit `backend/openapi.json` (the contract test fails otherwise) and, if the frontend has an `api:types` script, run `cd frontend && npm run api:types` so the screen code sees the new types.
5. **Check:** if `workflow.config.json` has `checks`, run each one whose `paths` match what you changed (`cd <cwd> && <command>`); otherwise `cd backend && ./gradlew test --no-daemon`. This includes the architecture rules when the project has them (`src/test/kotlin/**/architecture/`, protected: do not edit them to pass) and the OpenAPI contract test when there is one. Fix the code until it passes, then run `scripts/verify`.

Do not change tests that already passed to fit the new code unless the acceptance criteria changed and a person approved it.
