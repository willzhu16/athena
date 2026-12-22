---
name: artemis-workflow
description: Refine substantial ideas and improvement requests into an approved plan, then coordinate native specialists through delivery. Not for explanation-only requests or trivial edits.
---

# Conversation workflow

Use this on demand in a project enabled for `conversation-v1`. Keep the customer
conversation in the main thread: refine first, orchestrate after explicit approval.
Preserve accepted answers and existing authorization. For substantial work, run
[preview](references/delivery.md), open the drafts and show a summary and links
in chat before asking for approval. Discovery answers alone cannot authorize a
build. Clear small changes use a short plan and relevant checks.

Read only the references needed for the current phase:

| Work | Reference |
|---|---|
| Idea, consequential ambiguity, or improvement audit | [Refiner](references/refiner.md) |
| Approved execution, staffing, integration, or steering | [Orchestrator](references/orchestrator.md) |
| New visual direction or relevant UI states | [Designer](references/designer.md) |
| Independent business tests before implementation | [Tester](references/tester.md) |
| Independent browser journeys and visual comparison | [UI tester](references/ui-tester.md) |
| A bounded implementation packet | [Implementer](references/implementer.md) |
| Fresh-context review of the combined result | [Reviewer](references/reviewer.md) |
| Conflicting business rules before approval | [Business analyst](references/business-analyst.md) |
| Explain verified behavior to the owner | [Explainer](references/explainer.md) |
| Access, permissions, or sensitive data | [Security reviewer](references/security-reviewer.md) |
| Dependencies, migrations, or service boundaries | [Architecture reviewer](references/architecture-reviewer.md) |
| Measurable latency or resource targets | [Performance tester](references/performance-tester.md) |
| High-impact business edge cases | [Adversarial tester](references/adversarial-tester.md) |
| Choose a model mix and obtain approval before dispatch | [Models](references/models.md) |
| Preview drafts, record approval, freeze tests and verify | [Delivery command](references/delivery.md) |
| Reuse failure cases applicable to this task | [Regression catalog](references/regressions.md) |
| Approval package, checkpoints, evidence, delivery | [Artifacts](references/artifacts.md) |
| Smallest complete change and concise communication | [Style](references/style.md) |
| Behavioral evidence, full checks, bounded logs | [Verification](references/verification.md) |
| Before dispatch, optional services, interruption, resume | [Budget and resume](references/budget-and-resume.md) |
| Corrections or accepted requirement changes | [Learning](references/learning.md) |

For substantial execution, read artifacts, verification, and budget-and-resume.
Use the selected host's native workers with an explicitly approved model mix, at most three active
workers; workers never delegate. Verify worktree/file ownership at dispatch.
Keep testers and reviewers independent of implementation. A role change in the
same agent is not independence, and missing browser access is not a passed check.

Role wrappers embed the canonical role duties. Resolve shared contracts through
this discovered skill, never by assuming paths relative to an agent wrapper.
Prompts describe procedure; they do not enforce permissions or provider billing.
Generic approval never authorizes new spending, publishing, merging, or fleet adoption.

### Learned lessons

- Keep refinement open while consequential ambiguity remains; a short final spec
  must not become a question cap or hide material technical tradeoffs.
- A later snapshot cannot show what the owner saw. Check the files and links
  at the first approval question, including after a revision (EVAL-17).
