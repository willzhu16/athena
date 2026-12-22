# Conversation workflow

Projects can opt into the same review workflow in Claude Code and Codex.
Compilation installs the selected tools' roles and the local delivery command.
The workflow leaves the project's permission tier and deployment policy unchanged.

## Acceptance criteria

- AC-401: legacy output stays unchanged; opted-in projects receive complete workflow assets for each selected host.
- AC-402: invalid workflow values fail clearly; output conflicts produce no partial writes or overwritten owner files.
- AC-403: compilation is deterministic, doctor detects drift and damaged ownership, and disabling requires complete adoption rollback.
- AC-404: both hosts receive equivalent canonical duties, resolvable references, and measured costs within existing budgets.
- AC-405: validate the latest approved plan, model mix and working copies before dispatch.
- AC-406: freeze the failing baseline once and flag changed tests until an independent reviewer accepts each repair.
- AC-407: bind full verification to the approved command and current inputs. A rerun invalidates old evidence.
- AC-408: require independent review, the explainer and applicable UI and design evidence for readiness.
- AC-409: replace separate checkpoints atomically and preserve the last good save on rejected input.
- AC-410: preview readable drafts and visuals before approval and block dispatch unless the decision matches the current preview.

Live workflow behavior is evaluated separately in `evals/conversation-workflow.md`;
passing these repository checks does not establish that an agent followed a prompt.
