import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { type AthenaConfig, compile, validateConfig, writeOutputs } from './compile.ts';
import { doctor } from './doctor.ts';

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
const manifest = '.athena/workflow-files.json';
const roles = [
  'designer',
  'tester',
  'ui-tester',
  'implementer',
  'reviewer',
  'business-analyst',
  'explainer',
  'security-reviewer',
  'architecture-reviewer',
  'performance-tester',
  'adversarial-tester',
];
const temporary: string[] = [];
const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const project = (config = enabled) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-workflow-'));
  temporary.push(dir);
  put(dir, '.athena/config.json', JSON.stringify(config));
  put(dir, '.github/ISSUE_TEMPLATE/task.yml', 'name: task\n');
  return dir;
};
const snapshot = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [
        join(entry.parentPath, entry.name),
        readFileSync(join(entry.parentPath, entry.name), 'utf8'),
      ]),
  );
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('conversation workflow adoption', () => {
  it.each(['review-protocol', 'verify-change', 'write-a-packet'])(
    'AC-401: legacy projects keep an owner-created Codex %s skill',
    (name) => {
      const dir = project(legacy);
      const path = `.agents/skills/${name}/SKILL.md`;
      put(
        dir,
        path,
        '---\nname: owner-checks\ndescription: Owner local checks\n---\nOwner procedure\n',
      );
      const original = readFileSync(join(dir, path), 'utf8');
      writeOutputs(dir, compile(legacy, inputs));
      expect(doctor(dir, inputs.instructionsDir).every((check) => check.ok)).toBe(true);
      expect(readFileSync(join(dir, path), 'utf8')).toBe(original);
    },
  );

  it('AC-401: preserves legacy output and adds portable assets only when opted in', () => {
    const old = compile(legacy, inputs);
    expect(Object.keys(old.files)).not.toContain(manifest);
    expect(Object.keys(old.files).filter((path) => path.startsWith('.agents/'))).toEqual([]);
    expect(old.files['.claude/commands/conductor.md']).toBe(
      readFileSync(join(inputs.commandsDir, 'conductor.md'), 'utf8'),
    );
    const files = compile(enabled, inputs).files;
    expect(files['.claude/skills/artemis-workflow/SKILL.md']).toBe(
      files['.agents/skills/artemis-workflow/SKILL.md'],
    );
    expect(files['.agents/skills/artemis-workflow/SKILL.md']).toContain('name: artemis-workflow');
    for (const role of roles) {
      expect(files[`.claude/agents/artemis-${role}.md`]).toContain(`name: artemis-${role}`);
      expect(files[`.codex/agents/artemis-${role}.toml`]).toContain(`name = "artemis-${role}"`);
    }
    for (const skill of ['review-protocol', 'verify-change', 'write-a-packet']) {
      expect(files[`.agents/skills/${skill}/SKILL.md`]).toContain(`name: ${skill}`);
      expect(files[`.claude/skills/${skill}/SKILL.md`]).toBe(
        old.files[`.claude/skills/${skill}/SKILL.md`],
      );
    }
    expect(files['.claude/settings.json']).toBe(old.files['.claude/settings.json']);
    expect(files['.codex/config.toml']).toBe(old.files['.codex/config.toml']);
  });

  it.each([null, false, 1, {}, [], 'unknown', ''])(
    'AC-402: rejects invalid workflow value %j',
    (workflow) => {
      expect(() => validateConfig({ ...legacy, workflow })).toThrow(/workflow/);
    },
  );

  it('AC-402: reports a collision without changing any existing file', () => {
    const dir = project();
    put(dir, '.codex/agents/artemis-reviewer.toml', 'owner content');
    const before = snapshot(dir);
    expect(() => writeOutputs(dir, compile(enabled, inputs))).toThrow(/conflict/i);
    expect(snapshot(dir)).toEqual(before);
  });

  it('AC-402: adopts the exact legacy conductor but preserves a customized one', () => {
    const dir = project();
    writeOutputs(dir, compile(legacy, inputs));
    writeOutputs(dir, compile(enabled, inputs));
    expect(doctor(dir, inputs.instructionsDir).every((check) => check.ok)).toBe(true);
    const conflict = project();
    put(conflict, '.claude/commands/conductor.md', 'owner command');
    const before = snapshot(conflict);
    expect(() => writeOutputs(conflict, compile(enabled, inputs))).toThrow(/conflict/i);
    expect(snapshot(conflict)).toEqual(before);
  });

  it('AC-403: recompiles deterministically and repairs drift only for owned files', () => {
    const dir = project();
    const outputs = compile(enabled, inputs);
    writeOutputs(dir, outputs);
    const before = snapshot(dir);
    writeOutputs(dir, compile(enabled, inputs));
    expect(snapshot(dir)).toEqual(before);
    const role = '.codex/agents/artemis-reviewer.toml';
    put(dir, role, 'changed');
    expect(doctor(dir, inputs.instructionsDir).find((check) => check.name === role)?.ok).toBe(
      false,
    );
    writeOutputs(dir, outputs);
    expect(doctor(dir, inputs.instructionsDir).every((check) => check.ok)).toBe(true);
  });

  it('AC-403: doctor rejects a linked role directory even when its bytes match', () => {
    const dir = project();
    writeOutputs(dir, compile(enabled, inputs));
    const source = join(dir, '.codex/agents');
    const destination = join(dir, 'linked-agent-fixture');
    renameSync(source, destination);
    symlinkSync(destination, source, 'junction');
    expect(
      doctor(dir, inputs.instructionsDir).some(
        (check) => !check.ok && check.name === '.codex/agents/artemis-reviewer.toml',
      ),
    ).toBe(true);
  });

  it.each([
    '.agents/skills/artemis-workflow/references/tester.md',
    '.claude/agents/artemis-designer.md',
    manifest,
  ])('AC-403: doctor detects a missing workflow artifact %s', (path) => {
    const dir = project();
    writeOutputs(dir, compile(enabled, inputs));
    rmSync(join(dir, path));
    expect(
      doctor(dir, inputs.instructionsDir).some((check) => !check.ok && check.name === path),
    ).toBe(true);
  });

  it.each(['{}', '{', JSON.stringify({ schemaVersion: 1, files: ['../outside', manifest] })])(
    'AC-403: damaged ownership cannot authorize writes: %s',
    (inventory) => {
      const dir = project();
      writeOutputs(dir, compile(enabled, inputs));
      put(dir, manifest, inventory);
      const before = snapshot(dir);
      expect(() => writeOutputs(dir, compile(enabled, inputs))).toThrow(
        /inventory|ownership|conflict/i,
      );
      expect(snapshot(dir)).toEqual(before);
      expect(doctor(dir, inputs.instructionsDir).some((check) => !check.ok)).toBe(true);
    },
  );

  it('AC-403: removing the flag does not silently leave a disabled-looking workflow', () => {
    const dir = project();
    writeOutputs(dir, compile(enabled, inputs));
    put(dir, '.athena/config.json', JSON.stringify(legacy));
    expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback|workflow/i);
    expect(
      doctor(dir, inputs.instructionsDir).some((check) => !check.ok && /workflow/.test(check.name)),
    ).toBe(true);
  });

  it('AC-403: missing inventory does not permit a legacy overwrite of active workflow assets', () => {
    const dir = project();
    writeOutputs(dir, compile(enabled, inputs));
    rmSync(join(dir, manifest));
    put(dir, '.athena/config.json', JSON.stringify(legacy));
    const before = snapshot(dir);
    expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback|workflow/i);
    expect(snapshot(dir)).toEqual(before);
  });

  it.each([
    '.athena/delivery.mjs',
    '.codex/agents/artemis-performance-tester.toml',
    '.claude/agents/artemis-architecture-reviewer.md',
    '.claude/skills/artemis-workflow/references/regressions.md',
    '.agents/skills/artemis-workflow/references/delivery.md',
  ])('AC-403: detects an incomplete rollback with only %s left', (path) => {
    const dir = project(legacy);
    writeOutputs(dir, compile(legacy, inputs));
    const remaining = compile(enabled, inputs).files[path];
    expect(remaining).toBeDefined();
    put(dir, path, remaining);
    const before = snapshot(dir);
    expect(
      doctor(dir, inputs.instructionsDir).some((check) => !check.ok && check.name === path),
    ).toBe(true);
    expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback|workflow/i);
    expect(snapshot(dir)).toEqual(before);
  });

  it.each(['review-protocol', 'verify-change', 'write-a-packet'])(
    'AC-403: reports the remaining Codex %s skill after an incomplete rollback',
    (name) => {
      const dir = project(legacy);
      const path = `.agents/skills/${name}/SKILL.md`;
      put(dir, path, compile(enabled, inputs).files[path]);
      const before = snapshot(dir);
      expect(
        doctor(dir, inputs.instructionsDir).some((check) => !check.ok && check.name === path),
      ).toBe(true);
      expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback|workflow/i);
      expect(snapshot(dir)).toEqual(before);
    },
  );

  it('AC-403: a remaining generated Codex skill is detected with Windows line endings', () => {
    const dir = project(legacy);
    const path = '.agents/skills/verify-change/SKILL.md';
    put(dir, path, compile(enabled, inputs).files[path].replaceAll('\n', '\r\n'));
    expect(
      doctor(dir, inputs.instructionsDir).some((check) => !check.ok && check.name === path),
    ).toBe(true);
    expect(() => writeOutputs(dir, compile(legacy, inputs))).toThrow(/rollback|workflow/i);
  });

  it('AC-404: both hosts receive identical canonical references and role obligations', () => {
    const files = compile(enabled, inputs).files;
    const refs = Object.keys(files).filter((path) =>
      path.startsWith('.agents/skills/artemis-workflow/references/'),
    );
    expect(refs.length).toBeGreaterThan(roles.length);
    for (const path of refs) expect(files[path.replace('.agents/', '.claude/')]).toBe(files[path]);
    for (const role of roles) {
      const body = files[`.agents/skills/artemis-workflow/references/${role}.md`].trim();
      expect(files[`.claude/agents/artemis-${role}.md`]).toContain(body);
      expect(files[`.codex/agents/artemis-${role}.toml`]).toContain(
        JSON.stringify(body).slice(1, -1),
      );
    }
  });

  it.each(roles)('AC-404: %s leaves model and effort selection to dispatch', (role) => {
    const { files } = compile(enabled, inputs);
    const claude = files[`.claude/agents/artemis-${role}.md`];
    const codex = files[`.codex/agents/artemis-${role}.toml`];
    expect(claude).toContain(`name: artemis-${role}`);
    expect(codex).toContain(`name = "artemis-${role}"`);
    const frontmatter = claude.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    expect(frontmatter).toBeDefined();
    expect(frontmatter).not.toMatch(/^\s*(?:model|effort|reasoning_effort)\s*:/im);
    expect(codex).not.toMatch(/^\s*(?:model|effort|(?:model_)?reasoning_effort)\s*=/im);
  });
});
