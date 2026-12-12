import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { harnessLint } from './harness-lint.ts';

const root = dirname(fileURLToPath(import.meta.url));
const fixtures: string[] = [];
const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-workflow-harness-'));
  fixtures.push(dir);
  for (const path of [
    'instructions',
    'permissions',
    'commands',
    'hooks',
    'skills',
    'harness-scorecard.json',
  ]) {
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  return dir;
};
const report = (dir: string) =>
  harnessLint(
    join(dir, 'instructions'),
    join(dir, 'permissions'),
    join(dir, 'commands'),
    join(dir, 'hooks'),
    join(dir, 'skills'),
  );
afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('workflow harness guarantees', () => {
  it('AC-404: includes the opt-in entry and role descriptions in its cost report', () => {
    const result = report(root);
    expect(result.findings.find((finding) => finding.name === 'workflow bundle budget')?.ok).toBe(
      true,
    );
    expect(result.findings.find((finding) => finding.name === 'workflow metadata budget')?.ok).toBe(
      true,
    );
    expect(result.findings.find((finding) => finding.name === 'workflow references')?.ok).toBe(
      true,
    );
    expect(result.scorecard).toHaveProperty('workflow');
  });

  it('AC-404: rejects an unreachable workflow reference', () => {
    const dir = fixture();
    const path = join(dir, 'skills/artemis-workflow/SKILL.md');
    mkdirSync(dirname(path), { recursive: true });
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, `${source}\n[Missing](references/missing.md)\n`);
    expect(report(dir).findings.find((finding) => finding.name === 'workflow references')?.ok).toBe(
      false,
    );
  });

  it('AC-404: missing workflow sources are failed findings rather than a crash', () => {
    const dir = fixture();
    rmSync(join(dir, 'skills/artemis-workflow'), { recursive: true, force: true });
    const result = report(dir);
    expect(result.findings.find((finding) => finding.name === 'workflow references')?.ok).toBe(
      false,
    );
  });

  it('AC-404: prices an enabled bundle beyond the legacy ceiling as a failure', () => {
    const dir = fixture();
    const path = join(dir, 'instructions/00-universal.md');
    writeFileSync(path, `${readFileSync(path, 'utf8')}\n${'extra '.repeat(15)}\n`);
    expect(
      report(dir).findings.find((finding) => finding.name === 'workflow bundle budget')?.ok,
    ).toBe(false);
  });

  it('AC-404: an unreadable reference fails the report without crashing', () => {
    const dir = fixture();
    const path = join(dir, 'skills/artemis-workflow/references/tester.md');
    rmSync(path);
    mkdirSync(path);
    expect(report(dir).findings.find((finding) => finding.name === 'workflow references')?.ok).toBe(
      false,
    );
  });
});
