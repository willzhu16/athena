# Review protocol

Review the integrated change against its agreed requirements before the
maintainer decides whether to merge. The [review skill](skills/review-protocol/SKILL.md)
contains the procedure for Claude Code and for Codex projects using the optional
[conversation workflow](skills/artemis-workflow/SKILL.md).

## Conversation-v1 review and delivery

For an [enabled project](conductor.md#opt-in-conversation-workflow), judge the integrated
result against its immutable approved package and existing gates. A fresh native worker
reviews the combined diff and runnable behavior without rewriting the patch being judged.
Workers use the explicitly approved model mix within the selected host.
Switching one agent between roles does not establish independence. These additions do
not authorize merging, publishing, new dependencies, or a paid review service.

The independent tester derives expectations from approved scenarios and public interfaces
before reading the implementation patch. The fresh reviewer owns review.json for
the final run. Follow the [delivery contract](skills/artemis-workflow/references/delivery.md)
for test changes, independent UI checks and original designer approval of new
directions. Review the meaningful red-run evidence and
compare final test contents with the recorded path/SHA-256 baseline. Explain necessary
test repairs; silently weakening, skipping, or deleting an expectation is invalid.
Changed meaning goes back to refinement and invalidates affected old evidence even with
an unchanged AC ID. The acceptance gate checks ID association, not assertion meaning or
test-first ordering; baselines on shared files are evidence, not a tamper-proof boundary.

Run relevant checks and exercise the combined result. For UI work, require independent
browser journeys and comparison with the selected design reference. Record automated
assertions separately from visual judgment: a screenshot does not establish behavior,
and functional tests alone do not establish design fidelity. Missing browser or native
delegation capability leaves that check incomplete. For trivial text/style edits, use
relevant inspection/checks rather than artificial unit tests; every bug still needs its
regression to fail before the fix.

The [verification contract](skills/artemis-workflow/references/verification.md) retains
all applicable gates and full verification after integration. Focused/quick green runs
are partial. Inspect completion and exit status independently of bounded log excerpts;
retain full reports locally. Name failures, skips, and unperformed checks. Local success
is not GitHub CI, and coverage/mutation do not prove complete business requirements.

After verified integration, update the existing explainer and use the
[delivery contract](skills/artemis-workflow/references/artifacts.md#delivery): completed
outcomes, incomplete/unverified work, deviations and their approval, verification,
observed usage/cost or unknown, lessons, and next action. Compare with approval before
claiming no deviations; an unapproved deviation is a finding, not retrospective permission.
Corrections update the relevant [canonical lesson](skills/artemis-workflow/references/learning.md)
and receive a visible progress/report note. Requirement changes trigger test/evaluation/doc
impact review; a status-only message does not require meaningless edits.

The existing anti-loop rules below remain binding. Follow
[budget and resume](skills/artemis-workflow/references/budget-and-resume.md) when usage
interrupts verification: checkpoint factual partial state, stop affected owned work where
possible, and never buy fallback or restart automatically. User-triggered continuation
checks actual artifacts/jobs and reruns stale or interrupted checks before claiming a pass.

## When an author-agent may claim "done"

Only when local gates are green:

1. typecheck, lint, tests — including **one new test that fails without the change**
   (regression rule).
2. gitleaks, semgrep clean.
3. For behaviour-affecting changes: **evidence of exercising the change for real** in the
   PR (command output, curl transcript, screenshot). Green tests prove the tests pass, not
   that the feature works.

## Independent review in a fresh session

The reviewer reads the **diff against the task packet** — not the whole repo, not against
its own taste.

**Blocking findings:**

1. A new dependency introduced without human acknowledgment.
2. An acceptance criterion with no covering test. **This one is now mechanical**:
   `pnpm acceptance` fails the build for it, so a reviewer should never be the first
   thing to notice it. Criteria carry ids and tests claim them by name — see
   `task-packet.md`. A reviewer finding this by eye means the gate was not run or the
   criterion has no id.
3. Demonstrated correctness or security defects introduced or exposed by the change,
   including regressions, data loss, or violations of the packet's constraints. Cite a
   concrete failure scenario and evidence; a speculative concern is not a blocker.

**Style and speculative improvements are advisory.** A finding must cite `file:line`
and a concrete failure scenario. "Could be cleaner" is not a finding — style belongs to the linter, which already
ran. The author-agent may `wontfix` an advisory finding with one sentence of reasoning; the
human sees both sides at merge time.

An author may not dismiss a demonstrated defect as advisory just because an acceptance
criterion omitted it. If resolving it would exceed scope, stop and ask the human to
decide; the human remains the final merge gate.

## Anti-loop rules (binding on all agents)

1. **Max two review rounds** per PR. Round three = stop, summarise the disagreement, human
   decides.
2. A review finding cites `file:line` + a concrete failure scenario, or it is invalid.
3. Respect the project's recorded decisions and the packet's non-goals. Raise an
   architectural disagreement as a separate proposal.
4. The author-agent may `wontfix` an advisory finding with one sentence; it is not silently
   dropped.
5. If a fix fails the same check twice, stop and investigate the cause before retrying.

## Session log (last block of every agent PR description)

```
## Session log
Tool/model: <tool>/<model>
Packet: #<issue>, or none
Plan: before-first-edit | mid-task | none
Gates: <the gates you actually ran>
Retries: <N> gate failures before green
Abstained: no, or yes — <what you stopped and asked about>
Tried: <the approach that worked, in one line>
Dead ends: <what was attempted and abandoned, and why — this is the valuable part>
Decisions and why: <choices not spelled out in the packet, with the reason>
```

Use recurring failures to improve automated checks and guidance. The log records
information that a diff alone cannot show, such as when planning occurred, how
often verification failed and which decisions needed clarification.
Platform's `scripts/session-log.sh` validates a block and rejects an unfilled `<placeholder>`;
the [template](https://github.com/willzhu16/platform/blob/v1/handbook/templates/session-log.md)
carries a worked example that platform's own CI checks.
