# Artifacts and evidence

For substantial work, use `docs/changes/<slug>/` with a lowercase hyphenated slug,
resolved inside the repo without path traversal. Small bounded changes use existing
task/PR notes for a short plan and evidence; do not manufacture this whole structure.

| Path | Purpose |
|---|---|
| `spec.md` | Short owner page: goal, behavior/examples, non-goals, design/stack, costs, limits |
| `plan.md` | Engineering contracts, dependencies/tasks, file ownership, gate commands |
| `workflow.json` | Proposed models, tests, inputs, full check and visual paths |
| `preview.json` | Generated ID and hashes of the latest proposed revision |
| `progress.md` | Current phase, assignments, completed/pending work, blockers, next action |
| `progress/<task-id>.md` | One worker's bounded checkpoint, with exactly one assigned writer |
| `evidence.md` | Expected failures, green runs, review findings, exercised flows, hashes |
| `delivery.md` | Concise honest result linked to evidence and the verified explainer |
| `approved/revision-NNN/` | Immutable approved package and approval record |
| `design/` | Supplied reference index and approved mockups, only for visual work |

## Approval

Lead with an owner page normally targeting 400-650 words, shorter when sufficient.
Include material costs, limits, and approval decisions there; link detailed contracts
instead of hiding a material tradeoff in them. Use a useful mockup or diagram with a
caption/text description. Present behavior, design, stack/dependencies, decomposition,
testing, and delivery boundaries as one approval package.

Use the [delivery command](delivery.md) before requesting approval. Open and
link the drafts and visuals alongside the chat summary. If any are unavailable,
report the blocker instead of asking. After explicit agreement, `approve` saves
the previewed files, [model mix](models.md), decision and hashes together in
`approved/revision-NNN/`. Never backfill approvals.
Keep private conversation transcripts out of committed files. Never
invent an approval or infer one from discovery answers. Hashes detect changed content;
they do not authenticate the human. Preserve old revisions and create a new one for
approved changes to expectations. Do not rewrite an approved snapshot in place.

## Progress and recovery

Only the main thread writes `progress.md`. Keep a current summary, targeting 300 words,
with phase, approved revision, branch/worktree paths, role assignments, outstanding work,
and next action. Phases are `refining`, `awaiting-approval`, `testing`, `implementing`,
`reviewing`, `documenting`, `ready`, `blocked`, `paused-usage`, or `cancelled`.
Link detailed evidence instead of appending a session diary. No daemon watches this file.

Each worker exclusively writes its own `progress/<task-id>.md`, recording:

- Task/role, status (`pending`, `running`, `complete`, `blocked`), approved revision.
- Owned paths/worktree, base commit, and current changed paths.
- Completed work, latest command/run ID and observed result, incomplete actions.
- Exact next action and owned job/process handles with command and start time.

Checkpoint after completed tasks, meaningful test results, and before dispatch or
stopping. The delivery checkpoint command writes a temporary sibling, then
atomically replaces the checkpoint, keeping the old version if replacement
fails. Never delete the old checkpoint first. On recovery verify job identity before
using a saved handle/PID; process identifiers can be reused. Keep facts and decisions,
not private reasoning, secrets, personal data, or full conversation transcripts.

## Evidence and expectation baseline

Record commands, expected/observed outcomes, tool/version, run/artifact paths, relevant
content hashes, and reviewer identity. Reuse original test-runner reports. A test baseline
lists authored path + SHA-256 + meaningful red-run reference before implementation.
The reviewer compares final tests against it and examines any changed expectation.
Baseline records support review; shared filesystem access is not a tamper-proof barrier.

Link evidence to the approved revision and actual source state. An unchanged criterion
ID with changed meaning needs impact review and fresh affected checks; old results
cannot verify it. For accepted behavior/prompt/spec changes, record tests/evaluations/docs
updated or a specific no-impact reason. A chat message changing no requirement needs
no ceremonial rewrite. Keep full logs in the approved local artifact location and
use bounded relevant excerpts in the conversation.

## Delivery

Target at most 250 words in `delivery.md`, linking details. Use these same categories
in the final conversation response without duplicating every artifact:

- **Completed:** delivered outcomes and verified acceptance criteria.
- **Incomplete/unverified:** unmet criteria, blockers, missing capabilities, and checks
  not performed. An interim result remains incomplete, with a resumable next action.
- **Deviations:** changed scope/design/stack, reason, and approval reference. Say none
  only after comparing with approval. Unapproved deviations are findings, not permission.
- **Verification:** full/partial result, failures/skips, local/browser evidence, and CI
  separately. A local pass does not establish GitHub CI success.
- **Usage/cost:** observed figures and new charges, or explicitly unknown. Missing
  telemetry is not zero cost; do not invent savings percentages or token-to-dollar rates.
- **Lessons and next action:** relevant rules/tests changed, their paths, and any owner
  decision still needed.

Update the existing explainer after integrated behavior is verified. If absent, use
HOW-IT-WORKS.html with a short overview, one process/stack diagram, user flows, and known
limits. The task directory carries engineering evidence; the explainer stays readable.
