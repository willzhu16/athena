# Task packet

A task packet records the scope, constraints and acceptance criteria for a change.
Use a GitHub issue or a Markdown file in the project. Small fixes may skip the
packet but still need the relevant checks. The [packet skill](skills/write-a-packet/SKILL.md)
contains the procedure for Claude Code and for Codex projects using the optional
conversation workflow.

## For conversation-v1 projects

The [conversation workflow](conductor.md#opt-in-conversation-workflow) begins with the
owner's problem, not a demand that the owner arrive with packets. The refiner resolves
consequential ambiguity through business examples and transparent technical tradeoffs.
Lead approval with a short owner page covering goal, behavior, non-goals, design/stack,
costs, limits and the proposed [model mix](skills/artemis-workflow/references/models.md).
Link detailed contracts and decomposition. Obtain explicit approval of the plan and
model mix. Discovery answers alone do not authorize implementation.

After approval, reuse the fields below and add the approved revision, dependencies,
allowed paths, worktree/base, checkpoint writer, and expected evidence to each bounded
packet. Include relevant repo guidance and pointers; do not paste the entire chat or
every specialist prompt. The orchestrator can adjust staffing and sequencing within
scope without seeking a second decomposition approval.

Use [artifacts](skills/artemis-workflow/references/artifacts.md) for
`docs/changes/<slug>/spec.md`, detailed `plan.md`, immutable `approved/revision-NNN/`,
bounded main/worker progress, evidence, and delivery. Record the actual approval reference
and content hashes; hashes detect change but do not authenticate the owner. Give every
worker a disjoint or serialized write scope. Small bounded edits use brief existing
task notes and relevant checks instead of the full artifact structure.

Business examples establish inputs, action, and observable result before implementation.
An independent tester turns them into executable tests, records a meaningful behavioral
failure, and saves test path/SHA-256 baselines. A new app may establish minimal runnable
interfaces first; missing imports or a broken harness are not red behavior. Independent
UI checks cover the approved journeys and reference where relevant. See
[verification](skills/artemis-workflow/references/verification.md) for full checks and
bounded logs, and [review](review-protocol.md#conversation-v1-review-and-delivery) for
expectation review and reporting limits.

Criterion IDs establish test-name association, not semantic correctness or test-first
ordering. A changed expectation needs impact review and fresh affected evidence even
when its ID stays the same. Material new scope/design/cost requires a newly approved
revision before affected work resumes; preserve the old package. Review tests, evaluations,
and the explainer for accepted changes, recording updates or a specific no-impact reason.

## Base packet fields

If you cannot fill every field, the work is not ready to delegate: go back to thinking.

---

**Goal**
: One sentence, outcome not activity. ("Users can reset their password", not "edit auth.ts".)

**Non-goals**
: Files and behaviours the agent must NOT touch. At least one entry — an empty non-goals
  field means the packet is not ready. This is the highest-value field for bounding an agent.

**Acceptance criteria**
: Observable, checkable statements, **each given a stable id**: `- AC-1: ...`. A test claims
  a criterion by writing that id followed by a colon in its name, on the `it` or on a
  `describe` around several:

      it('AC-1: reports drift when .athena/project.md is edited without recompiling', ...)

  The colon is what separates a claim from a mention, so a test that merely discusses AC-10
  is not counted as covering it. `pnpm acceptance <packet> <test-report>` then fails the
  build for any criterion with no passing test, any test claiming an id the packet dropped,
  any reused id, and any packet with no criteria at all. `packets/acceptance-gate.md` is a
  worked example. "Done" is no longer demonstrated one by one by a person — it is checked.

  A criterion that genuinely cannot be tested (a manual check) still needs saying out loud:
  write it without an id so the gate does not claim it is covered, and say in the PR how it
  was verified.

**Constraints**
: Applicable ADRs / DECISIONS entries by ID; performance and security notes; anything the
  agent must honour but that is not obvious from the code.

**Pointers**
: Paths, docs, and prior-art links — never pasted file contents. The agent reads files
  itself; bulk-pasting context is what these layers exist to avoid.

**Done means**
: All required checks pass and every acceptance criterion has supporting evidence.
  Include `acceptance / acceptance` where configured and add project-specific checks.

---

Branch: `agent/<tool>/<task-slug>`. PR title carries the packet number: `feat: … (#42)`.
The PR description ends with the session log (see `review-protocol.md`).
