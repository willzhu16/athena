import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { type AthenaConfig, compile, writeOutputs } from './compile.ts';
import { doctor } from './doctor.ts';
import { workflowPathIssue } from './workflow.ts';

const root = dirname(fileURLToPath(import.meta.url));
const inputs = {
  instructionsDir: join(root, 'instructions'),
  permissionsDir: join(root, 'permissions'),
  commandsDir: join(root, 'commands'),
  hooksDir: join(root, 'hooks'),
  skillsDir: join(root, 'skills'),
  projectLayer: '',
};
const legacy: AthenaConfig = {
  athenaVersion: 'v1',
  stack: 'ts',
  targets: [],
  tools: ['claude', 'codex'],
};
const enabled: AthenaConfig = { ...legacy, workflow: 'conversation-v1' };
const temporary: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-workflow-mutation-'));
  temporary.push(dir);
  return dir;
};
const put = (dir: string, relative: string, text: string) => {
  mkdirSync(dirname(join(dir, relative)), { recursive: true });
  writeFileSync(join(dir, relative), text);
};
const project = () => {
  const dir = scratch();
  put(dir, '.athena/config.json', JSON.stringify(legacy));
  put(dir, '.github/ISSUE_TEMPLATE/task.yml', 'name: task\n');
  writeOutputs(dir, compile(legacy, inputs));
  return dir;
};
const sourceSkills = (source: string) => {
  const dir = scratch();
  cpSync(inputs.skillsDir, dir, { recursive: true });
  put(dir, 'verify-change/SKILL.md', source);
  return dir;
};

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    expect(dirname(dir)).toBe(tmpdir());
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('workflow discovery and rollback boundaries', () => {
  it('AC-402: an uninspectable destination cannot be treated as a missing file', () => {
    const destination = '.agents/invalid\0name';
    expect(workflowPathIssue(scratch(), destination)).toBe(
      `cannot inspect workflow destination: ${destination}`,
    );
  });

  it('AC-401: the enabled conductor has discovery metadata and routes to an installed skill', () => {
    const { files } = compile(enabled, inputs);
    const command = files['.claude/commands/conductor.md'];
    const frontmatter = command.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    expect(frontmatter?.[1] ?? '').toMatch(/^description:\s*\S.*$/m);
    const body = command.slice(frontmatter?.[0].length ?? 0);
    const destination = body.match(/\.claude\/skills\/[^\s/]+\/SKILL\.md/)?.[0];
    expect(destination).toBe('.claude/skills/artemis-workflow/SKILL.md');
    expect(files[destination ?? '']).toBe(
      readFileSync(join(inputs.skillsDir, 'artemis-workflow/SKILL.md'), 'utf8'),
    );
  });

  it.each(['review-protocol', 'verify-change', 'write-a-packet'])(
    'AC-401: blank frontmatter lines do not make an owner-created %s skill Athena-owned',
    (name) => {
      const dir = project();
      const path = `.agents/skills/${name}/SKILL.md`;
      const owner = `---\nname: ${name}\n\ndescription: Owner local checks\n---\nOwner procedure.\n`;
      put(dir, path, owner);
      expect(doctor(dir, inputs.instructionsDir).filter((check) => !check.ok)).toEqual([]);
      expect(() => writeOutputs(dir, compile(legacy, inputs))).not.toThrow();
      expect(readFileSync(join(dir, path), 'utf8')).toBe(owner);
    },
  );

  it('AC-401: an owner document quoting generated frontmatter is not an adopted skill', () => {
    const dir = project();
    const path = '.agents/skills/verify-change/SKILL.md';
    const generated = compile(enabled, inputs).files[path];
    const owner = `# Owner notes\n\nExample generated document:\n\n\`\`\`markdown\n${generated}\`\`\`\n`;
    put(dir, path, owner);
    expect(doctor(dir, inputs.instructionsDir).filter((check) => !check.ok)).toEqual([]);
    expect(() => writeOutputs(dir, compile(legacy, inputs))).not.toThrow();
    expect(readFileSync(join(dir, path), 'utf8')).toBe(owner);
  });

  it.each([
    '.claude/skills/artemis-workflow/SKILL.md',
    '.agents/skills/artemis-workflow/SKILL.md',
    '.claude/skills/artemis-workflow/references/tester.md',
    '.agents/skills/artemis-workflow/references/tester.md',
    '.claude/agents/artemis-reviewer.md',
    '.codex/agents/artemis-reviewer.toml',
  ])('AC-403: a lone remaining %s blocks incomplete rollback', (path) => {
    const dir = project();
    const output = compile(enabled, inputs).files[path];
    put(dir, path, output);
    expect(
      doctor(dir, inputs.instructionsDir).some((check) => !check.ok && check.name === path),
    ).toBe(true);
    expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback/);
    expect(readFileSync(join(dir, path), 'utf8')).toBe(output);
  });

  it.each([
    { label: 'opening', source: 'description: Independent verification.\n---\n# Checks\n' },
    { label: 'closing', source: '---\ndescription: Independent verification.\n# Checks\n' },
  ])('AC-404: missing $label frontmatter cannot produce a Codex skill', ({ source }) => {
    const skillsDir = sourceSkills(source);
    expect(() => compile(enabled, { ...inputs, skillsDir })).toThrow(/frontmatter/);
  });

  it('AC-404: only a frontmatter name field satisfies Codex skill discovery', () => {
    const source =
      '---\ndescription: Independent verification.\nalternate-name: example\n---\n' +
      '# Checks\n\nAn example field follows:\nname: body-example\n';
    const skillsDir = sourceSkills(source);
    const { files } = compile(enabled, { ...inputs, skillsDir });
    const rendered = files['.agents/skills/verify-change/SKILL.md'];
    const frontmatter = rendered.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    expect(frontmatter).toMatch(/^name: verify-change$/m);
    expect(frontmatter).toMatch(/^description: Independent verification\.$/m);
    expect(rendered.split('\n---\n')[1]).toBe(source.split('\n---\n')[1]);
  });
});
