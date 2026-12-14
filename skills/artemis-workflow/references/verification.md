# Verification and its limits

BDD means approved business examples with inputs, actions, and expected results.
TDD means observing the relevant executable test fail before implementing the behavior.
Use the existing test runner; no new framework is required just for Given/When/Then words.
Test public behavior: unit checks for rules, integration checks for boundaries, browser
checks for critical UI journeys. Keep applicable coverage, mutation, property, security,
and deployment smoke gates. All existing required checks still apply.

The independent tester begins with approved scenarios and public interfaces before
seeing the implementation patch. Record a meaningful failure caused by missing/wrong
behavior, then path/SHA-256 test baselines and red-run references before handoff.
Missing imports or a broken harness are not behavioral evidence. New apps may establish
minimal runnable scaffolding/interfaces first, then must fail an assertion before
feature implementation. Every bug fix needs a regression test on the unfixed behavior.
A trivial text/style edit needs relevant inspection/checks, not an artificial unit test.

Use the existing `- AC-N: ...` packet syntax and `AC-N:` test names. An ID match proves
association only: it cannot establish assertion meaning, independence, or test-first
ordering. The fresh reviewer compares final tests with the baseline and inspects repairs.
Changing requirement meaning, even while retaining its ID, requires impact review and
fresh affected evidence. Quietly deleting, skipping, or weakening expectations is invalid.

For UI work, author critical journey checks before UI implementation. Exercise the actual
browser for input/validation, navigation, state changes, save/reload when specified,
keyboard/focus, and a narrow viewport. Include the plan's relevant empty/loading/error
states. Use the project's existing browser tooling. Prefer
accessible locators, isolated fixtures, and observable waits. Compare the live result
with the approved visual reference separately from automated assertions. Preserve useful
failure screenshots/traces and a compact checklist. Missing browser access is incomplete.

Run focused checks while iterating, then full verification after integration. Use the
project's full command recorded in `.athena/project.md`. Preserve existing script
names and required checks. Report local verification separately from GitHub CI.
Exercise changed behavior beyond compilation.

## Local verification runners

The [delivery command](delivery.md) captures the project's full verification
command. Each project supplies its own test runner. Reuse a suitable existing
entry point. If the project needs a wrapper, keep it local and compose the
existing checks. The following contract describes a possible wrapper.

Required runner behavior:

- Default runs all declared suites. `--quick` selects quick suites; `--suite <name>`
  selects exactly one known suite. Reject unknown/combined selectors and empty selections.
  Quick/focused success is explicitly `PARTIAL`, even when its exit code is zero.
- Config is `{schemaVersion: 1, suites: [{name, argv, quick, timeoutMs}]}`. Require unique
  safe-slug names, nonempty string argv arrays, boolean quick, positive finite integer
  timeoutMs, and a nonempty suite list. Every listed suite is required for a full pass.
- Run sequentially at project root with a tested platform launcher; never evaluate a
  config string as shell code. Missing/invalid config or commands, spawn errors, nonzero
  exits, timeouts, and interruptions fail. Stop at failure and label the remainder NOT RUN.
  Stop owned child processes on timeout/interruption without touching unrelated processes.
- Use unique gitignored `.artemis/runs/<run-id>/` directories. Save each suite's stdout
  and stderr, retaining original runner reports/screenshots. Persist `running` before
  launching any suite and atomically update after each result. An interrupted or unfinalized
  run cannot have a passing summary; abrupt termination may leave the last saved state.
- `summary.json` indexes status: `schemaVersion`, `runId`, `mode` (full/quick/suite),
  `status` (running/passed/failed/partial), and `suites`. Each suite has `name`, `status`
  (pending/running/passed/failed/not-run), `exitCode` (integer/null), `durationMs`
  (integer/null), `reason` (string/null), and `logPath`. It does not replace test reports.
  Exit zero only when all selected suites pass; partial success still reports partial.
- Print run ID, mode, suite status/duration, final status, and artifact paths. On failure
  show at most the last 40 lines and 8 KiB, explicitly marked as an excerpt. Keep full
  logs on disk. Output truncation must never change the failure or completion status.

Write the runner regression tests before the runner. Use only fake local suites in
temporary fixture projects: pass, fail beyond the display cap, hang, exit unexpectedly,
fail to spawn, invalid config, partial selection, paths with spaces, and interruption
cleanup. Include the runner's own tests in the full suite. Its fixtures must never
recursively launch that suite. Use synthetic or redacted data in logs.

Agents inspect summaries, targeted `rg -n`, and bounded tail excerpts (or PowerShell
`Select-Object -Last`), increasing the slice when needed. Check exit status and completion
independently of visible log length. A truncated excerpt cannot show that an event never
happened. Reduced output saves context, not coverage or machine execution time.

## Interpreting results

| Evidence | Establishes | Does not establish |
|---|---|---|
| compile/doctor tests | Generated assets are correct and fresh | A host followed their instructions |
| Acceptance gate | Criterion IDs have passing test-name claims | Correct meanings or test-first order |
| Coverage/mutation | Execution and sensitivity to tested changes | Complete business requirements |
| Independent agents and baselines | Recorded authorship and expectation review | Tamper-proof isolation on shared files |
| Live host trial | Observed behavior in that host/version | Guaranteed future reliability or savings |

Report full/partial checks, failures, skips, local/browser/CI evidence, and limits honestly.
Before declaring completion, reread the complete diff against approval, check applicable
failure paths and integration boundaries, and run something that exercises the outcome.
Two failed fixes or two unresolved review rounds stop that loop for diagnosis and an
owner decision; repeated guesses are not verification.

### Learned lessons

- Serialize checks that rewrite or copy the same report files; concurrent coverage
  and mutation runs can invalidate each other's inputs.
- When exact-copy fixtures fail under mutation, inspect preprocessing before changing
  expectations; the mutation tool may have changed the fixture bytes itself.
