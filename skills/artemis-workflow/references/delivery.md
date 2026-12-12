# Readiness for substantial changes

Use Node from the project root. The installed program is `.athena/delivery.mjs`.
Run it only after checking generated files with Athena doctor. Use the existing
project suite and keep short edits on their existing lighter path.

## Prepare and approve

In `docs/changes/<slug>/` write the owner spec and plan. Propose the model mix
in the plan and show any costs, limits and exceptions. After explicit approval,
copy the exact working `spec.md`, `plan.md`, the following `workflow.json` and
any chosen mockup into `approved/revision-001/`. Include `approval.md` with the
owner's decision, reference, date and accepted models. Use a public-safe summary
and keep private messages and raw logs out of version control. Store a filename to
SHA-256 map covering each of those files, including approval.md, in `hashes.json`.
Use filenames relative to that revision. Always verify the decision against the
conversation. Local files cannot authenticate an owner or a worker.

Example for a new visual direction when the owner selects the current session
model for all roles:

```json
{
  "host": "codex",
  "models": {
    "orchestrator": "inherit", "designer": "inherit", "tester": "inherit",
    "ui-tester": "inherit", "implementer": "inherit", "reviewer": "inherit"
  },
  "ui": "new",
  "design": "mock.html",
  "tests": ["tests/order.test.ts", "e2e/board.spec.ts"],
  "inputs": ["src", "tests", "e2e", "scripts", "index.html", "package.json", "pnpm-lock.yaml", "playwright.config.ts"],
  "verify": ["node", "scripts/verify.mjs"],
  "explainer": "HOW-IT-WORKS.html"
}
```

- Use `codex` or `claude` and the [approved models](models.md). Include every
  staffed role. UI options are `none`, `existing` (UI tester) and `new` (UI tester,
  original designer and approved reference). Treat major redesigns as new.
- Plan the test filenames ahead of time. Include all relevant source, test,
  build, configuration, shared fixtures and dependency inputs. The command
  checks additions and deletions recursively inside declared directories.
  Omitted inputs cannot be checked. Exclude volatile outputs, task records,
  secrets and dependency caches. Use project-relative paths with forward
  slashes, no links. The explainer and declared tests are always fingerprinted.
- Choose an explicit, trusted full command that exits nonzero on missing,
  skipped, interrupted or failed required checks. Use executable argv, no
  shell expansion. Prefer the platform's direct executable over a shell shim.
  On Windows use Node directly for a JS runner. A quick pass is partial.

## Commands in order

Substitute the slug for `my-change`. Except for the approved design filename,
evidence paths below are project-relative. Use distinct, stable worker IDs.

1. `node .athena/delivery.mjs my-change plan` validates the latest approval and
   prints its host and model roster. Before dispatch run
   `node .athena/delivery.mjs my-change model codex tester inherit` with the
   intended host, role and model. A mismatch blocks the assignment. Verify
   actual host capabilities and billing separately.
2. The tester runs the failing tests, then saves `red.json` in the task folder,
   for example `{"tester":"t1","reason":"Expected overdue first, got today","report":".artemis/runs/red.log"}`.
   Have the independent tester run `node .athena/delivery.mjs my-change baseline`
   once before feature code. It freezes the red evidence and test hashes into
   `baseline.json`. Check that the failure is behavioral. A setup failure is invalid.
3. After integration, exercise the result and update the explainer. Run
   `node .athena/delivery.mjs my-change verify -- node scripts/verify.mjs`
   using the exact approved arguments after `--`. This invalidates prior success
   before launching the full suite. Keep outputs out of inputs and serialize
   runs. Read the run ID from `verified.json` and bounded excerpts from its log.
4. A fresh independent reviewer checks the actual diff, behavior, all changed
   tests, specialist findings and the verified explainer. The reviewer owns
   `review.json` in the task folder. For example:

```json
{
  "runId": "<actual run ID>", "implementer": "i1", "reviewer": "r1",
  "verdict": "approved", "evidence": "docs/changes/my-change/progress/review.md",
  "testChanges": {"e2e/board.spec.ts": "Scoped selector to the dialog. Cancel still receives focus."},
  "uiTester": "u1", "browser": ".artemis/runs/browser.json",
  "visual": "docs/changes/my-change/progress/visual.md",
  "designer": "d1", "designSignoff": "docs/changes/my-change/progress/design.md",
  "hashes": {
    "docs/changes/my-change/progress/review.md": "<SHA-256>",
    ".artemis/runs/browser.json": "<SHA-256>",
    "docs/changes/my-change/progress/visual.md": "<SHA-256>",
    "docs/changes/my-change/progress/design.md": "<SHA-256>"
  }
}
```

Only include applicable fields. Hash the evidence files you actually reviewed.
Use run-specific copies. A later nonempty report can still invalidate approval.
UI work needs actual browser and visual evidence.
For new designs record the original designer's independent acceptance of the live
result against the selected reference. A missing designer leaves that check open.
Identify each baseline repair by path in `testChanges` and explain why it preserves
the outcome. Changed meaning requires a new approval and new tests.

5. `node .athena/delivery.mjs my-change` checks readiness without rerunning the
   suite. Only a successful result allows “ready for owner review”. The check
   validates hashes, recorded identities, verdict and presence of evidence.
   Inspect the evidence itself. A shared writable folder is not tamper-proof.
   Report gaps, actual model use and costs separately. No merge authority.

## Recovery

Pipe nonempty Markdown to `node .athena/delivery.mjs my-change checkpoint`
for aggregate progress or append a worker slug for its separate checkpoint.
Use one writer per file. The command writes a sibling then renames it. On failure
check the old checkpoint and actual work before resuming. Recheck the approved
mix. A new successful run requires fresh review. On a new approved revision
archive prior red, baseline, verification and review records together under a
revision-specific evidence directory before collecting new evidence. Never
replace the baseline to excuse changed expectations.
