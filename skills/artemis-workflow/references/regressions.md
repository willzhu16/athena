# Regression catalog

Select only rows relevant to the approved behavior. Turn the example into a test
in the project's existing suite. Derive outcomes from its business rules. Keep the
original failing evidence and the test that prevents recurrence in that project.

| Risk | Exercise | Inspect |
|---|---|---|
| Ordering | Conflicting dates and priorities, then equal keys | Exact identities and order, including the tie breaker. A count alone misses reversals. |
| Optional dates | Partly erase a date by keyboard, then deliberately clear it | An incomplete date may expose an empty value. Verify native validity and persisted data in both add and edit. |
| Input limits | Paste with surrounding spaces, at the limit and one past it | HTML may truncate before validation. Check the stored result after reload. |
| Error recovery | Fail twice, retry successfully, then reload | Focus remains on the actionable control and only the intended change persists. |
| Destructive action | Open, press Escape, reopen and confirm | Check safe initial focus, cancellation, target identity and return focus. |
| Locators | Use names that overlap controls, like “Retry” in a title | Verify exact accessible role and name within the correct region. |
| Shared resources | Start two test listeners alongside a manual preview | Allocate loopback ports at bind time. Close only owned listeners. Isolate shared outputs too. |
| Interrupted runs | Stop a rerun, hold a summary file briefly and then persistently | Never reuse a stale pass. Preserve the last intact checkpoint and surface persistent failure. |
| Review artifacts | Replace a passing report with a nonempty failed report at the same path | Check the reviewed bytes against the saved digest before claiming readiness. |

Promote a new pattern only after reproducing it. Keep project-specific details in
the project guide. Add a small local test or fault exercise alongside a new shared
row and tell the owner what it prevents. Remove duplicates when promoting a lesson.
