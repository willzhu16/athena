# Athena

Athena compiles shared engineering guidance into project-specific instructions
for Claude Code and Codex. Its `doctor` command detects when installed files drift
from their sources. The compiler runs locally and produces deterministic output.

## Try it in a temporary directory

Use Node.js 24 and the pnpm version in [package.json](package.json).
From the repository root, run the following in Bash. The example creates a
temporary target because `compile` writes into the directory you give it.

```bash
pnpm install --frozen-lockfile
project=$(mktemp -d)
mkdir -p "$project/.athena" "$project/.github/ISSUE_TEMPLATE"
cat > "$project/.athena/config.json" <<'JSON'
{
  "athenaVersion": "local",
  "stack": "ts",
  "targets": [],
  "tools": ["claude", "codex"],
  "workflow": "conversation-v1"
}
JSON
cat > "$project/.github/ISSUE_TEMPLATE/task.yml" <<'YAML'
name: Task
description: Define a testable change
body:
  - type: textarea
    id: criteria
    attributes:
      label: Acceptance criteria
YAML
pnpm run compile "$project"
pnpm run doctor "$project"
```

Inspect `CLAUDE.md` and `AGENTS.md` in the temporary project. Add a project rule
to `.athena/project.md` and rerun `doctor`. It should report stale instructions.
Recompile and repeat the check to see the difference.

## How it works

1. [Compile](compile.ts) combines common, security, stack and target rules with
   the project's own guidance. Each tool receives its native configuration and
   [permission profiles](permissions/README.md).
2. [Doctor](doctor.ts) compares the installed files with their expected contents.
   It also checks for the project's task template, which the project supplies.
3. [Harness lint](harness-lint.ts) checks the instruction sources, permission
   claims, reference links and the [instruction budget](harness-scorecard.json).

The [conversation workflow](conductor.md#opt-in-conversation-workflow) is
optional. Omit `workflow` for the base installation. With it enabled, the agent
works through examples with you, then saves the spec and plan. You get a short
summary in chat and links to those files and any mockups before you decide.
If the plan or model assignments change, you get to see what changed and
decide again. Independent tests precede implementation. A fresh reviewer
evaluates the integrated change.

For example, a test that checks the number of returned items can miss a broken
sort order. The [delivery check](skills/artemis-workflow/references/delivery.md)
flags edits to the original tests and requires a reviewer to explain why each
change preserves the approved behavior. It also checks the current inputs and
reviewed evidence against the full verification run. Reviewers still judge
whether the assertions capture the right business rule.

## Development

```bash
pnpm typecheck
pnpm lint
pnpm harness-lint
pnpm test
pnpm acceptance packets reports/tests.json
```

Run `pnpm test:mutation` separately to measure how often deliberate changes in
the compiler and related checks cause tests to fail. See the
[workflow evaluation guide](evals/conversation-workflow.md) for exercises
that require a live agent host.
