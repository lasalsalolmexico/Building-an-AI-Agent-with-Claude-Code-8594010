---
description: Run npm test and report the TDD result in plain English
allowed-tools: Bash(npm test:*), Bash(git status:*), Bash(git diff:*), Bash(git log:*), Read, Grep, Glob
---

Run the test suite and report what happened. Do not propose or make fixes.

## 1. Run

Run exactly `npm test` from the repo root. It is the only supported entry point (PRD §16.2): it type-checks with `tsc --noEmit`, then runs vitest with `.env` loaded. Never run `npx vitest`, `vitest` or `tsc` directly instead.

Never echo API keys or `.env` contents, even if they appear in the output.

## 2. Pass

If `npm test` exits 0, reply with one line and stop:

> All green — N tests passed.

N is the vitest "Tests ... passed" count. Exception, because PRD §16.2 says green must never mean skipped: if any tests were skipped or a `[skip]` warning was printed, say instead:

> N tests passed, M skipped (missing `<VAR>`) — not fully green.

## 3. Fail

If it exits non-zero, gather evidence before classifying:

- The failing test names and their first assertion or error message.
- `git status --short` and `git diff HEAD --stat`: which test files and which `src/` files are new or changed since the last commit.
- `git log --oneline -5` if the working tree is clean, to find the most recent change.
- If needed, read the failing test and the `src/` file it imports to see whether the asserted symbol or shape exists.

Then classify as exactly one of these:

- **Expected TDD red:** the failing test is new or just edited, and what it asserts on (an export, a field, a behavior) is not built yet in `src/`. A type error like "has no exported member" or "Cannot find module" for a symbol the new test imports counts here.
- **Regression:** the failing test is unchanged since the last commit (it used to pass), and `src/` code changed. Name the test and the likely culprit change (file, plus the function or commit).
- **Test bug:** the test was just edited, the code it targets exists, and the test asserts something wrong: it contradicts the PRD, the implementation's real behavior, or itself (wrong field name, wrong import path, impossible expectation).

If `tsc` failed before vitest ran, classify the type error the same way, by whether the error is in a new test, unchanged test, or changed `src/` file.

If vitest reports `No test files found` or `No test suite found in file`, say so in one sentence instead (no tests written yet, or an empty test file).

Reply with one sentence: the classification, the test name, and the reason. Then stop. Do not suggest a fix, do not edit files, do not re-run.

Examples:

> Expected TDD red: `searchWeb returns results` fails because `src/tools/tavily.ts` doesn't export `searchWeb` yet — you're on track.

> Regression: `listPreferences reads preferences.md` used to pass and now fails; likely culprit is the path change in `src/memory/preferences.ts` (uncommitted).

> Test bug: `structureProspect` test asserts `leadScore <= 10` but PRD §7 defines `leadScore` as 1–100, and the implementation matches the PRD.
