# Spending, checkpoints, and resume

Use already-authorized included subscription usage and local tools. Before dispatching
extra agents or optional services, establish the selected host's billing mode from
available settings/evidence and record it. Unknown is not free. Generic plan approval
does not authorize new charges, credit purchases/consumption, usage-credit fallback,
overage, subscriptions, hosted resources, paid images, or API-key fallback. Do not change
billing settings or buy credits. Existing access does not authorize new spending.
Never infer dollar cost from token counts or subscription use.

An exception requires explicit owner approval naming provider/action, expected cost,
currency, hard ceiling, time/scope, and recurrence, recorded with the plan. If a safe
ceiling cannot be enforced, pause the action and propose a bounded alternative. Prompts
cannot impose a provider billing cap. When automatic credits/overage can activate,
require evidence of included-only mode or a provider-side cap that prevents new spending.
An unavailable control is a limitation to report, not permission to continue billing.

Read the models reference. Require explicit approval of the proposed mix before
dispatch, even for inherited models. A new mix needs a new decision. Check the
observed model and availability again on resume and keep the same host.
Do not purchase API access to automate native-host trials or route around a usage limit.
Do not add a service, daemon, queue, hosted reviewer, or cross-host dispatch mechanism.
Retain the maximum three active workers, with no recursive delegation.

## Checkpoint while work is healthy

Hard interruption may allow no final write. Persist factual state after each completed
task, meaningful test result, and before dispatch, using the artifacts contract. Each
worker writes only its assigned checkpoint; the main thread owns aggregate progress.
Record approved revision, owned paths/worktree, base/current diff, completed/incomplete
actions, latest command/run/result, and exact next action. Record owned job handles,
command, and start time if work can outlive a turn. Write checkpoints atomically.

Keep logs and original reports on disk with bounded conversation excerpts. Never put
credentials, sensitive personal data, hidden reasoning, or full chat transcripts in
checkpoint/evidence files. Preserve safe partial work and another person's changes.

## When usage interrupts work

An explicit quota-exhausted signal, user-provided limit, or reliable host warning that
work cannot safely continue means stop new dispatch. Ask active workers to checkpoint
and stop, and use available host controls to stop owned workers. If possible, persist
phase `paused-usage`, partial check results, and next action, then yield. Do not claim
inaccessible processes stopped. An interrupted test is not a pass; record its state.
Do not poll for reset, automatically restart, buy credits, or try paid fallback.

Context fullness, unavailable usage telemetry, and subscription limits are different.
Never invent remaining percentages or reset times. Missing quota telemetry means record
unknown and continue checkpointing within known safe billing; missing billing safety
means pause the affected billable action. A provider reset alone does not authorize work.

## User-triggered continuation

When the user says continue, recover in the same host where possible:

1. Read the approved revision, main/worker checkpoints, and relevant evidence. A fresh
   session can recover from these files without replaying the whole conversation.
2. Inspect actual branch/worktree/base, current diffs, artifacts, baseline hashes, and
   recorded jobs. Verify process identity from command/start details before using a PID;
   do not trust a reused handle or an earlier summary alone.
3. Reconcile completed edits, pending integration, partial runs, and changes since checks.
   Avoid duplicate work. Rerun stale or interrupted checks; never promote a running summary
   to passed. Stop/recover only owned jobs, after checking their actual state.
4. Reconfirm any changed billing/capability conditions and resume within existing approval.
   Do not require reapproval of unchanged scope. A material behavior/design/cost change
   goes through a new approved revision before the affected work continues.

Report what was recovered, what remains uncertain, and the next action briefly. If
delegation or browser capability is missing, prepare safe work but retain the independent
or live check as incomplete. Manual role switching is not independent verification.
