# Lessons and accepted changes

After a user correction or escaped defect, identify the demonstrated failure and the
smallest preventive test or rule. Do not turn an untested explanation into permanent
policy. Reproduce a bug and preserve a regression that fails before the fix; use an
observable workflow evaluation for a prompt failure instead of matching prompt wording.

Write the lesson in the relevant canonical Markdown:

- Project-specific guidance belongs in `.athena/project.md`.
- Shared workflow guidance belongs in the source reference that owns the behavior.
- A skill-caused issue belongs in that skill's Learned lessons section.

Never hand-edit compiled/generated instructions. Resolve the source location and inspect
its existing guidance first. Respect scope and cross-repo review rules: if the canonical
source is outside the authorized change, record a proposed lesson in local task evidence
and report the source update still needed. Do not silently broaden the task.

Keep each lesson to one or two lines: observed failure, preventive action, and a useful
regression/evidence link. Deduplicate existing lessons; fold repeated lessons into the
core rule and remove only superseded entries. Maintain guidance, not a session diary.
Mention the lesson and its path in the next progress update and final report.

For every accepted change to behavior, prompts, or specs, review affected tests,
evaluations, and explainer claims. Update them or record a specific no-impact reason.
Preserve accepted decisions and approval history. Changed meaning requires fresh affected
evidence even with an unchanged AC ID; a new material outcome needs a new approved revision.
A conversation message changing no requirement does not demand meaningless edits.

Consult the shared regression catalog before adding a new pattern. Link the
demonstrated failure to a preventive test. Keep only general examples in shared
guidance and surface project-specific corrections in the next progress update.
