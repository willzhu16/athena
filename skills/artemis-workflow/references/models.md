# Choose capacity with the owner

In the main conversation, recommend the smallest team that can independently
verify the outcome. Include a short table in the plan with role, task, proposed
model, reason and any usage uncertainty. Explicitly ask the owner to approve the
mix with the plan. A generic go-ahead without the proposed mix is insufficient.
The owner may edit the proposal in workflow.json. A preference is not approval.

Before approval, clarify requirements and sketch options in the current session.
If a designer or analyst should help before the complete plan exists, show that
limited mix first and obtain explicit approval for it. Preserve that decision.
Do not dispatch even an inherited model until the relevant mix is approved.
No extra approval for unchanged roles, tasks and mix.

## Choose by task, not job title

| Work | Starting recommendation | Reconsider when |
|---|---|---|
| Ambiguous discovery, integration, independent review | Current strong session model | Recommend a stronger session before planning if evidence suggests it is needed |
| Bounded checks, straightforward fixtures, plain-language summaries | A lighter included worker if it can do the task | Hidden dependencies, repeated failures or missing coverage |
| Test design for business rules, data loss, authority boundaries, concurrency | Strong reasoning and fresh context | The task becomes a mechanical replay of established cases |
| Visual design or UI comparison | Included model with the required visual and browser capabilities | The model cannot inspect the approved references or live evidence |

Check actual availability in this host. Give a concrete model name when proposing
a switch. If capability or availability is unknown, propose `inherit` explicitly
and explain the uncertainty. A cheaper model that misses a defect is a poor saving.
Never promise token savings or infer pricing from names or permission tiers.

## Apply the approved mix

- Record the approved mapping under `models` in the [delivery plan](delivery.md)
  and include the approval reference. The orchestrator stays in the parent's
  current session. If it needs a different model, recommend a user switch and
  verify the active session before proceeding. Never change account defaults.
- Use the current host's native per-worker selection. For Codex use a fresh
  context with the selected role and supported model override. For Claude use
  a supported per-invocation alias. Pass no override for `inherit`. Check for
  host overrides that change the effective choice. The wrappers intentionally
  do not pin a model or change sandbox permissions.
- Verify `plan`, then check each proposed assignment after approval with
  `node .athena/delivery.mjs <slug> model <host> <role> <model>`. Pass the exact
  approved value, including `inherit`. Include the approved role and model in the
  bounded packet. Record the requested and observed model in the checkpoint,
  or explicitly mark the observation unavailable. If unavailable selection,
  a mismatch, a different host, or a new role would change the approved mix,
  pause that assignment and ask for just the delta. Never silently substitute,
  promote a worker, or route around a usage limit.
- Apply [spending and resume](budget-and-resume.md) separately. Approval of a
  model never authorizes a charge. File checks validate the recorded plan only.

Host references: [Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)
and [Claude subagents](https://code.claude.com/docs/en/sub-agents).
