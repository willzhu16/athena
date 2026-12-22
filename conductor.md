# Conductor mode

The main conversation coordinates native subagents. Parallel writers use separate
Git worktrees. Every worker follows the project's permission tier and required checks.

Projects can opt into the conversation workflow in Claude Code or Codex. When
`workflow` is omitted, Claude Code still receives the original
[`commands/conductor.md`](commands/conductor.md). With the workflow enabled,
the same command opens the shared procedure.

## Opt-in conversation workflow

Set `"workflow": "conversation-v1"` in the target's `.athena/config.json`, retaining its
existing stack, targets, tools, and permission tier, then compile into that intended
target and run doctor. Omission preserves legacy outputs; any other supplied workflow
value is invalid. This is project opt-in, not a template default or fleet rollout.
See the [repo contract](CLAUDE.md#opt-in-conversation-workflow) for host paths, collision
preflight, ownership inventory, and complete adoption rollback.

The compiled entry directs agents to load the canonical
[artemis-workflow skill](skills/artemis-workflow/SKILL.md) automatically for substantial
ideas and improvement requests. It is an on-demand procedure with native
host adapters, not an orchestration framework. Explanation-only requests and trivial
edits do not start a full build workflow. A run stays in its selected Codex or Claude
host; there is no cross-tool dispatch or new service.

The main thread first acts as [refiner](skills/artemis-workflow/references/refiner.md):
business questions, observable examples, honest technical pros/cons, and as many follow-up
rounds as consequential ambiguity requires. Carry answers forward and update decisions
and uncertainty regularly. The short owner page leads; detailed engineering contracts
are linked. For a new visual direction, prepare alternatives and a selected mockup.
Include a recommended [model per task](skills/artemis-workflow/references/models.md).
Run [preview](skills/artemis-workflow/references/delivery.md), open the drafts
and show a chat summary with direct links to the spec, plan and visuals. If a
draft is unavailable, resolve it before asking. Ask for the plan and mix together.
Only record the preview the owner explicitly accepted, then check it before dispatch.
If a designer or analyst needs to start earlier, approve that limited mix first.
Discovery answers alone are not approval, and the approved decomposition needs no second
approval. An improvement audit waits for the owner's selection before implementation.

After approval, the [orchestrator](skills/artemis-workflow/references/orchestrator.md)
assigns bounded packets in dependency order. Keep the existing maximum of three active
workers, use only the approved models within the chosen host and prohibit
recursive delegation. Verify isolated worktrees and disjoint ownership for parallel
writers; serialize overlaps. Independent testers record meaningful red behavior and test
baselines before implementation; independent UI verification and fresh-context review
judge the integrated result. Combine local work on an integration branch, run the full
applicable verification, update the verified explainer, and report evidence and limits.
No merge, push, publish, or new spending authority follows from orchestrating the work.

Use the [delivery command](skills/artemis-workflow/references/delivery.md) in
new substantial changes. The tester freezes the failing baseline before feature
work. The reviewer accepts any changed tests explicitly. A new visual direction
also needs the original designer's sign-off. `node .athena/delivery.mjs <slug>`
checks readiness against the current inputs and the latest approved model mix.

Use [task artifacts](skills/artemis-workflow/references/artifacts.md) under
`docs/changes/<slug>/` for the immutable approved revision, bounded progress, test evidence,
and honest delivery report. Workers each own a checkpoint; only the main thread writes
aggregate progress. A material scope/design/cost change stops affected work for an
approved delta; a status question does not replace the objective.

Follow [budget and resume](skills/artemis-workflow/references/budget-and-resume.md): establish
included-only usage before dispatch, never treat unknown billing as free, and obtain
explicit action/cost/ceiling approval before any spending exception. Persist progress
during normal work. A usage limit stops new dispatch and owned work where controls allow;
do not buy fallback access, poll for reset, or auto-restart. Resume only on the user's
request, checking actual git/artifact/job state and rerunning interrupted or stale checks.
Missing delegation/browser capability remains incomplete, not a substitute pass.

## Legacy protocol (workflow omitted)

1. **Decompose.** The conductor session reads a design spec and breaks it into task packets
   (`task-packet.md` format, filed as issues) with an explicit dependency order. Packets
   that touch overlapping files are flagged to serialize.
2. **Human approves the plan.** No work starts until the human approves the packet
   decomposition. This is the highest-leverage review point and it is cheap (minutes) —
   catching a bad split here saves hours of wrong work.
3. **Dispatch, max 3 concurrent.** The conductor spawns worker subagents in isolated git
   worktrees for packets whose dependencies are met. Limit concurrency to three
   workers so integration and review can keep pace.
4. **Workers are ordinary T1 agents.** Each gets its own branch, runs every gate, and opens
   a PR with a session log. Workers inherit the same compiled instructions.
5. **Conductor summarises and stops.** It posts one comment linking every PR in review
   order, then stops. The conductor **never merges, never reviews its own workers' output
   as a substitute for the review protocol, and never respawns a failed worker more than
   once** (anti-loop rule 5 applies across workers).

## Boundaries

- A team stays within its selected tool. Transferring work between tools requires
  an explicit handoff.
- Keep state in project files, Git and the issue tracker. No background service
  is required.
