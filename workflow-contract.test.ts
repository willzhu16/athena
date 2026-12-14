import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type AthenaConfig, compile, validateConfig, writeOutputs } from './compile.ts';
import { doctor } from './doctor.ts';

// Keep expected destinations independent of the renderer so an omitted output fails the test.
const athenaDir = dirname(fileURLToPath(import.meta.url));
const inputs = {
  instructionsDir: join(athenaDir, 'instructions'),
  permissionsDir: join(athenaDir, 'permissions'),
  commandsDir: join(athenaDir, 'commands'),
  hooksDir: join(athenaDir, 'hooks'),
  skillsDir: join(athenaDir, 'skills'),
  projectLayer: '# Project\n\nKeep the owner files intact.\n',
};
const inventoryPath = '.athena/workflow-files.json';
const deliveryPath = '.athena/delivery.mjs';
const previousRoles = [
  'designer',
  'tester',
  'ui-tester',
  'implementer',
  'reviewer',
  'business-analyst',
  'explainer',
];
const previousReferences = [
  'refiner',
  'orchestrator',
  ...previousRoles,
  'artifacts',
  'style',
  'verification',
  'budget-and-resume',
  'learning',
];
const specialists = [
  'security-reviewer',
  'architecture-reviewer',
  'performance-tester',
  'adversarial-tester',
];
const references = [...previousReferences, ...specialists, 'delivery', 'models', 'regressions'];
const legacySkills = ['review-protocol', 'verify-change', 'write-a-packet'];
const hostCases = [
  { label: 'Claude only', tools: ['claude'] },
  { label: 'Codex only', tools: ['codex'] },
  { label: 'both hosts', tools: ['claude', 'codex'] },
];

const legacyConfig = (tools = ['claude', 'codex'], tier?: number): AthenaConfig => ({
  athenaVersion: 'v1',
  stack: 'ts',
  targets: ['workers'],
  tools,
  ...(tier === undefined ? {} : { tier }),
});
const enabledConfig = (tools = ['claude', 'codex']) => ({
  ...legacyConfig(tools),
  workflow: 'conversation-v1' as const,
});

const workflowPaths = (tools: string[], previous = false): string[] => {
  const paths = previous ? [inventoryPath] : [inventoryPath, deliveryPath];
  const roles = previous ? previousRoles : [...previousRoles, ...specialists];
  const refs = previous ? previousReferences : references;
  if (tools.includes('claude')) {
    paths.push('.claude/commands/conductor.md', '.claude/skills/artemis-workflow/SKILL.md');
    paths.push(...refs.map((name) => `.claude/skills/artemis-workflow/references/${name}.md`));
    paths.push(...roles.map((role) => `.claude/agents/artemis-${role}.md`));
  }
  if (tools.includes('codex')) {
    paths.push('.agents/skills/artemis-workflow/SKILL.md');
    paths.push(...refs.map((name) => `.agents/skills/artemis-workflow/references/${name}.md`));
    paths.push(...roles.map((role) => `.codex/agents/artemis-${role}.toml`));
    paths.push(...legacySkills.map((name) => `.agents/skills/${name}/SKILL.md`));
  }
  return paths.sort();
};

const put = (projectDir: string, relative: string, bytes: string): void => {
  const path = join(projectDir, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
};
const saveConfig = (projectDir: string, config: unknown): void =>
  put(projectDir, '.athena/config.json', `${JSON.stringify(config, null, 2)}\n`);

// Seed the previous ownership scope independently of today's renderer. All of
// these bytes are deliberately stale so a partial upgrade is observable.
const seedPrevious = (projectDir: string, tools: string[]): void => {
  const files = workflowPaths(tools, true);
  for (const path of files) put(projectDir, path, 'Previously installed workflow\n');
  put(projectDir, inventoryPath, `${JSON.stringify({ schemaVersion: 1, files }, null, 2)}\n`);
};

const withProject = (config: AthenaConfig, check: (projectDir: string) => void): void => {
  const projectDir = mkdtempSync(join(tmpdir(), 'athena-workflow-contract-'));
  try {
    saveConfig(projectDir, config);
    put(projectDir, '.athena/project.md', inputs.projectLayer);
    put(projectDir, '.github/ISSUE_TEMPLATE/task.yml', 'name: task\n');
    put(projectDir, 'notes/owner.txt', 'Keep this user-owned file.\n');
    check(projectDir);
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
};

// Include directories and links, and never follow links. Byte equality alone would
// miss newly created empty directories after a partially completed write.
const snapshot = (projectDir: string): Record<string, string> => {
  const state: Record<string, string> = {};
  const visit = (relative: string): void => {
    for (const name of readdirSync(join(projectDir, relative)).sort()) {
      const child = relative ? `${relative}/${name}` : name;
      const path = join(projectDir, child);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) state[child] = `link:${readlinkSync(path)}`;
      else if (stat.isDirectory()) {
        state[child] = 'directory';
        visit(child);
      } else state[child] = `file:${readFileSync(path).toString('base64')}`;
    }
  };
  visit('');
  return state;
};

const runDoctor = (projectDir: string) =>
  doctor(
    projectDir,
    inputs.instructionsDir,
    inputs.permissionsDir,
    inputs.commandsDir,
    inputs.hooksDir,
    inputs.skillsDir,
  );
const installEnabled = (projectDir: string, tools = ['claude', 'codex']) => {
  const output = compile(enabledConfig(tools), inputs);
  for (const path of workflowPaths(tools)) expect(Object.keys(output.files)).toContain(path);
  writeOutputs(projectDir, output);
  expect(runDoctor(projectDir).filter((check) => !check.ok)).toEqual([]);
  return output;
};
const expectReported = (projectDir: string, path: string): void => {
  const before = snapshot(projectDir);
  const failures = runDoctor(projectDir).filter((check) => !check.ok);
  expect(failures.some((check) => `${check.name} ${check.detail}`.includes(path))).toBe(true);
  expect(snapshot(projectDir)).toEqual(before);
};
const filesHash = (files: Record<string, string>): string =>
  createHash('sha256')
    .update(
      JSON.stringify(
        Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
      ),
    )
    .digest('hex');

// Pre-workflow output digests use code-point order to stay stable across locales.
const legacyHashes: Record<string, string> = {
  'claude:0': 'b4ad492ed0e58a06c949b3e0738336c89c43dda06c3996ade354b41a92dd832f',
  'claude:1': 'aaf2512c0cc9b8fd10f8ced8eb1189a9db5825d8e0c48ee807779d00f74b15eb',
  'claude:2': 'c303cda15b0bd7ce2ff06ae33b21d9e475471266963c572b8d6cd5e755db38fb',
  'codex:0': 'c85d3e0c614a181a38765c1309cd19429d5cd1ab286eee20ece6432ec2b9d12e',
  'codex:1': '5bfc5a22be9285725776f85e8c61142d622030cf416dc28d21133426a5f8ab79',
  'codex:2': 'f4be31c926595767d49b8be2887baa0e50bdcce36bbb35f650bdf81efbc38bf2',
  'claude+codex:0': '43dd47a4f0db59f457f1c1cd660db10e289e32228c3fbd6bb2e2cab1eb436964',
  'claude+codex:1': '80162ac62ece6ade4b63c41619dfcc46bb47a4a68884016f774b0ad57f1acc54',
  'claude+codex:2': '6b6363e24ac376537fb14044249f45434b201f31d22cddca61115c96666bfb3f',
};

describe('AC-401: opt-in does not change existing projects', () => {
  for (const { label, tools } of hostCases) {
    for (const tier of [0, 1, 2]) {
      it(`keeps all legacy bytes for ${label} at tier ${tier}`, () => {
        const files = compile(legacyConfig(tools, tier), inputs).files;
        expect(filesHash(files)).toBe(legacyHashes[`${tools.join('+')}:${tier}`]);
      });
    }
    it(`keeps omitted tier identical to tier 1 for ${label}`, () => {
      expect(compile(legacyConfig(tools), inputs)).toEqual(compile(legacyConfig(tools, 1), inputs));
    });
  }
});

describe('AC-401 AC-403: complete deterministic outputs for the selected hosts', () => {
  for (const { label, tools } of hostCases) {
    it(`installs the exact workflow inventory for ${label}`, () => {
      const enabled = compile(enabledConfig(tools), inputs);
      const legacy = compile(legacyConfig(tools), inputs);
      const expected = workflowPaths(tools);
      expect(Object.keys(enabled.files).sort()).toEqual(
        [...new Set([...Object.keys(legacy.files), ...expected])].sort(),
      );
      expect(JSON.parse(enabled.files[inventoryPath])).toEqual({
        schemaVersion: 1,
        files: expected,
      });
      expect(enabled).toEqual(compile(enabledConfig(tools), inputs));
      withProject(enabledConfig(tools), (projectDir) => {
        writeOutputs(projectDir, enabled);
        const first = snapshot(projectDir);
        writeOutputs(projectDir, compile(enabledConfig(tools), inputs));
        expect(snapshot(projectDir)).toEqual(first);
        expect(runDoctor(projectDir).filter((check) => !check.ok)).toEqual([]);
      });
    });
  }

  it('copies canonical workflow references byte-for-byte to both hosts', () => {
    const { files } = compile(enabledConfig(), inputs);
    for (const relative of ['SKILL.md', ...references.map((name) => `references/${name}.md`)]) {
      const claude = `.claude/skills/artemis-workflow/${relative}`;
      const codex = `.agents/skills/artemis-workflow/${relative}`;
      expect(Object.keys(files)).toContain(claude);
      expect(Object.keys(files)).toContain(codex);
      const canonical = readFileSync(join(inputs.skillsDir, 'artemis-workflow', relative), 'utf8');
      expect(files[claude]).toBe(canonical);
      expect(files[codex]).toBe(canonical);
    }
  });

  it('ships one shared canonical delivery command regardless of the selected hosts', () => {
    for (const { tools } of hostCases) {
      const { files } = compile(enabledConfig(tools), inputs);
      expect(Object.keys(files).filter((path) => path.endsWith('/delivery.mjs'))).toEqual([
        deliveryPath,
      ]);
      expect(files[deliveryPath]).toBe(
        readFileSync(join(inputs.skillsDir, 'artemis-workflow', 'delivery.mjs'), 'utf8'),
      );
    }
  });

  it('makes existing procedures discoverable in Codex without altering their bodies', () => {
    const { files } = compile(enabledConfig(['codex']), inputs);
    for (const skill of legacySkills) {
      const source = readFileSync(join(inputs.skillsDir, skill, 'SKILL.md'), 'utf8');
      const rendered = files[`.agents/skills/${skill}/SKILL.md`];
      expect(rendered).toBeDefined();
      const name = rendered
        .match(/^name:\s*(.+)$/m)?.[1]
        .trim()
        .replace(/^['"]|['"]$/g, '');
      expect(name).toBe(skill);
      const sourceBody = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      const renderedBody = rendered.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      expect(renderedBody).toBe(sourceBody);
      expect(rendered.match(/^description:.*$/m)?.[0]).toBe(source.match(/^description:.*$/m)?.[0]);
    }
  });
});

const invalidWorkflows = [
  { label: 'explicit undefined', value: undefined },
  { label: 'null', value: null },
  { label: 'empty string', value: '' },
  { label: 'unknown version', value: 'conversation-v2' },
  { label: 'wrong case', value: 'Conversation-v1' },
  { label: 'trailing space', value: 'conversation-v1 ' },
  { label: 'boolean', value: false },
  { label: 'number', value: 1 },
  { label: 'object', value: {} },
  { label: 'array', value: ['conversation-v1'] },
];
describe('AC-402: supplied workflow values must be valid', () => {
  for (const { label, value } of invalidWorkflows) {
    it(`rejects ${label} through the public config and compile APIs`, () => {
      const config = { ...legacyConfig(), workflow: value };
      expect(() => validateConfig(config)).toThrow(/workflow/i);
      expect(() => compile(config as AthenaConfig, inputs)).toThrow(/workflow/i);
    });
    if (value !== undefined) {
      it(`reports ${label} in doctor without changing the project`, () => {
        withProject(legacyConfig(), (projectDir) => {
          saveConfig(projectDir, { ...legacyConfig(), workflow: value });
          const before = snapshot(projectDir);
          expect(runDoctor(projectDir)).toEqual([
            expect.objectContaining({
              name: 'config',
              ok: false,
              detail: expect.stringMatching(/workflow/i),
            }),
          ]);
          expect(snapshot(projectDir)).toEqual(before);
        });
      });
    }
  }
});

describe('AC-402 AC-403: upgrading the seven-role inventory', () => {
  for (const { label, tools } of hostCases) {
    it(`upgrades the exact previous inventory for ${label} and clears drift`, () => {
      withProject(enabledConfig(tools), (projectDir) => {
        seedPrevious(projectDir, tools);
        expectReported(projectDir, inventoryPath);
        installEnabled(projectDir, tools);
        const installed = JSON.parse(readFileSync(join(projectDir, inventoryPath), 'utf8'));
        expect(installed).toEqual({ schemaVersion: 1, files: workflowPaths(tools) });
        expect(readFileSync(join(projectDir, 'notes/owner.txt'), 'utf8')).toBe(
          'Keep this user-owned file.\n',
        );
      });
    });
  }

  const tools = ['claude', 'codex'];
  for (const path of [
    deliveryPath,
    '.claude/agents/artemis-security-reviewer.md',
    '.codex/agents/artemis-adversarial-tester.toml',
    '.agents/skills/artemis-workflow/references/models.md',
    '.claude/skills/artemis-workflow/references/performance-tester.md',
  ]) {
    it(`does not extend previous ownership to an existing ${path}`, () => {
      withProject(enabledConfig(tools), (projectDir) => {
        seedPrevious(projectDir, tools);
        put(projectDir, path, 'This belongs to the owner.\n');
        const before = snapshot(projectDir);
        const output = compile(enabledConfig(tools), inputs);
        expect(() => writeOutputs(projectDir, output)).toThrow(/conflict/i);
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
  }

  const previous = workflowPaths(tools, true);
  for (const { label, files } of [
    { label: 'missing entry', files: previous.slice(1) },
    { label: 'duplicate entry', files: [...previous, previous[0]].sort() },
    { label: 'foreign entry', files: [...previous, 'notes/owner.txt'].sort() },
    { label: 'partial upgrade', files: [...previous, deliveryPath].sort() },
    { label: 'wrong host', files: workflowPaths(['codex'], true) },
    { label: 'unsorted entries', files: [...previous].reverse() },
  ]) {
    it(`rejects a previous inventory with ${label} before writing`, () => {
      withProject(enabledConfig(tools), (projectDir) => {
        seedPrevious(projectDir, tools);
        put(projectDir, inventoryPath, JSON.stringify({ schemaVersion: 1, files }));
        const before = snapshot(projectDir);
        const output = compile(enabledConfig(tools), inputs);
        expect(() => writeOutputs(projectDir, output)).toThrow(/inventory|ownership/i);
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
  }
});

describe('AC-402: conflicting ownership leaves every project byte and directory intact', () => {
  const conflictCases = [
    {
      label: 'unowned delivery command',
      path: deliveryPath,
      contents: 'Owner script\n',
    },
    {
      label: 'unowned skill',
      path: '.claude/skills/artemis-workflow/SKILL.md',
      contents: 'Owner skill\n',
    },
    {
      label: 'unowned reference',
      path: '.agents/skills/artemis-workflow/references/learning.md',
      contents: 'Owner reference\n',
    },
    {
      label: 'unowned role',
      path: '.codex/agents/artemis-reviewer.toml',
      contents: 'name = "owner-role"\n',
    },
    {
      label: 'unowned Codex procedure',
      path: '.agents/skills/verify-change/SKILL.md',
      contents: 'Owner procedure\n',
    },
    {
      label: 'custom conductor',
      path: '.claude/commands/conductor.md',
      contents: 'Owner command\n',
    },
  ];
  for (const { label, path, contents } of conflictCases) {
    it(`refuses ${label} before touching any other destination`, () => {
      withProject(enabledConfig(), (projectDir) => {
        writeOutputs(projectDir, compile(legacyConfig(), inputs));
        put(projectDir, path, contents);
        const before = snapshot(projectDir);
        const output = compile(enabledConfig(), {
          ...inputs,
          projectLayer: '# Changed instructions\n',
        });
        expect(() => writeOutputs(projectDir, output)).toThrow();
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
  }

  const badInventories = [
    { label: 'malformed JSON', contents: '{' },
    {
      label: 'wrong schema',
      contents: JSON.stringify({ schemaVersion: 2, files: workflowPaths(['claude', 'codex']) }),
    },
    {
      label: 'missing manifest entry',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: workflowPaths(['claude', 'codex']).filter((path) => path !== inventoryPath),
      }),
    },
    {
      label: 'duplicate path',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: [...workflowPaths(['claude', 'codex']), inventoryPath].sort(),
      }),
    },
    {
      label: 'unsorted paths',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: workflowPaths(['claude', 'codex']).reverse(),
      }),
    },
    {
      label: 'unexpected user path',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: [...workflowPaths(['claude', 'codex']), 'notes/owner.txt'].sort(),
      }),
    },
    {
      label: 'parent traversal',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: [...workflowPaths(['claude', 'codex']), '../outside.txt'].sort(),
      }),
    },
    {
      label: 'absolute path',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: [...workflowPaths(['claude', 'codex']), '/outside.txt'].sort(),
      }),
    },
    {
      label: 'Windows absolute path',
      contents: JSON.stringify({
        schemaVersion: 1,
        files: [...workflowPaths(['claude', 'codex']), 'C:\\outside.txt'].sort(),
      }),
    },
  ];
  for (const { label, contents } of badInventories) {
    it(`refuses an existing destination with ${label} inventory`, () => {
      withProject(enabledConfig(), (projectDir) => {
        writeOutputs(projectDir, compile(legacyConfig(), inputs));
        put(projectDir, '.claude/agents/artemis-reviewer.md', 'Owner role\n');
        put(projectDir, inventoryPath, contents);
        const before = snapshot(projectDir);
        expect(() => writeOutputs(projectDir, compile(enabledConfig(), inputs))).toThrow();
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
    it(`refuses byte-identical adopted files when inventory has ${label}`, () => {
      withProject(enabledConfig(), (projectDir) => {
        const output = installEnabled(projectDir);
        put(projectDir, inventoryPath, contents);
        const before = snapshot(projectDir);
        expect(() => writeOutputs(projectDir, output)).toThrow();
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
  }

  it('does not adopt even byte-identical existing workflow files when inventory is missing', () => {
    withProject(enabledConfig(), (projectDir) => {
      const output = installEnabled(projectDir);
      rmSync(join(projectDir, inventoryPath));
      const before = snapshot(projectDir);
      expect(() => writeOutputs(projectDir, output)).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });

  it('rejects a configured-host mismatch in inventory rather than adopting the other host', () => {
    withProject(enabledConfig(['codex']), (projectDir) => {
      put(
        projectDir,
        inventoryPath,
        JSON.stringify({ schemaVersion: 1, files: workflowPaths(['claude']) }),
      );
      put(projectDir, '.claude/agents/artemis-reviewer.md', 'Keep this other host role\n');
      const before = snapshot(projectDir);
      expect(() => writeOutputs(projectDir, compile(enabledConfig(['codex']), inputs))).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });

  it('detects a late destination directory before overwriting earlier legacy outputs', () => {
    withProject(enabledConfig(), (projectDir) => {
      writeOutputs(projectDir, compile(legacyConfig(), inputs));
      mkdirSync(join(projectDir, '.codex/agents/artemis-ui-tester.toml'), { recursive: true });
      const before = snapshot(projectDir);
      const output = compile(enabledConfig(), {
        ...inputs,
        projectLayer: '# Must not be written\n',
      });
      expect(() => writeOutputs(projectDir, output)).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });

  it('detects a directory at an existing ordinary output before writing anything', () => {
    withProject(enabledConfig(), (projectDir) => {
      writeOutputs(projectDir, compile(legacyConfig(), inputs));
      rmSync(join(projectDir, '.codex/rules/artemis.rules'));
      mkdirSync(join(projectDir, '.codex/rules/artemis.rules'));
      const before = snapshot(projectDir);
      const output = compile(enabledConfig(), {
        ...inputs,
        projectLayer: '# Must not be written\n',
      });
      expect(() => writeOutputs(projectDir, output)).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });

  it('does not follow an existing link in a new destination parent', () => {
    withProject(enabledConfig(['codex']), (projectDir) => {
      // The link target is inside this disposable fixture; this test never risks
      // writing outside its scratch root even if the compiler follows the link.
      mkdirSync(join(projectDir, 'owner-directory'));
      put(projectDir, 'owner-directory/keep.txt', 'Owner link target\n');
      mkdirSync(join(projectDir, '.codex'));
      symlinkSync(
        join(projectDir, 'owner-directory'),
        join(projectDir, '.codex/agents'),
        'junction',
      );
      const before = snapshot(projectDir);
      expect(() => writeOutputs(projectDir, compile(enabledConfig(['codex']), inputs))).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });
});

describe('AC-403: drift is observable and normal regeneration preserves user files', () => {
  // Each missing file needs a full doctor run and two snapshots of the project.
  const batchSize = 10;
  for (const { label, tools } of hostCases) {
    const paths = workflowPaths(tools);
    for (let start = 0; start < paths.length; start += batchSize) {
      const batch = paths.slice(start, start + batchSize);
      const range = `${start + 1}-${start + batch.length}`;
      it(`reports every missing workflow destination for ${label} (${range})`, () => {
        withProject(enabledConfig(tools), (projectDir) => {
          const output = installEnabled(projectDir, tools);
          for (const path of batch) {
            rmSync(join(projectDir, path));
            expectReported(projectDir, path);
            put(projectDir, path, output.files[path]);
          }
        });
      });
    }
  }

  for (const path of [
    deliveryPath,
    '.claude/skills/artemis-workflow/SKILL.md',
    '.agents/skills/artemis-workflow/SKILL.md',
    ...references.flatMap((name) => [
      `.claude/skills/artemis-workflow/references/${name}.md`,
      `.agents/skills/artemis-workflow/references/${name}.md`,
    ]),
    ...legacySkills.map((name) => `.agents/skills/${name}/SKILL.md`),
  ]) {
    it(`reports changed installed procedure ${path}`, () => {
      withProject(enabledConfig(), (projectDir) => {
        const output = installEnabled(projectDir);
        put(projectDir, path, `${output.files[path]}\nA changed obligation.\n`);
        expectReported(projectDir, path);
      });
    });
  }

  for (const host of ['claude', 'codex']) {
    for (const field of [
      'name',
      'description',
      host === 'claude' ? 'body' : 'developer_instructions',
    ]) {
      it(`reports changed ${host} role ${field}`, () => {
        withProject(enabledConfig([host]), (projectDir) => {
          const output = installEnabled(projectDir, [host]);
          const path =
            host === 'claude'
              ? '.claude/agents/artemis-reviewer.md'
              : '.codex/agents/artemis-reviewer.toml';
          const source = output.files[path];
          const edited =
            field === 'body'
              ? `${source}\nChanged reviewer obligations.\n`
              : source.replace(
                  new RegExp(`^${field}\\s*[:=].*$`, 'm'),
                  host === 'claude'
                    ? `${field}: changed contract`
                    : `${field} = "changed contract"`,
                );
          expect(edited).not.toBe(source);
          put(projectDir, path, edited);
          expectReported(projectDir, path);
        });
      });
    }
  }

  it('reports missing, extra, duplicate and changed-schema inventory entries', () => {
    withProject(enabledConfig(), (projectDir) => {
      installEnabled(projectDir);
      const files = workflowPaths(['claude', 'codex']);
      for (const broken of [
        { schemaVersion: 1, files: files.slice(1) },
        { schemaVersion: 1, files: [...files, 'notes/owner.txt'].sort() },
        { schemaVersion: 1, files: [...files, files[0]].sort() },
        { schemaVersion: 2, files },
      ]) {
        put(projectDir, inventoryPath, JSON.stringify(broken));
        expectReported(projectDir, inventoryPath);
      }
    });
  });

  it('updates an owned edited role and reference without changing unrelated user files', () => {
    withProject(enabledConfig(), (projectDir) => {
      const output = installEnabled(projectDir);
      put(projectDir, '.claude/agents/custom-owner.md', 'Owner role\n');
      put(projectDir, '.agents/skills/custom-owner/SKILL.md', 'Owner skill\n');
      const userPaths = [
        'notes/owner.txt',
        '.claude/agents/custom-owner.md',
        '.agents/skills/custom-owner/SKILL.md',
      ];
      const originals = userPaths.map((path) => readFileSync(join(projectDir, path), 'utf8'));
      put(projectDir, '.codex/agents/artemis-reviewer.toml', 'Edited owned role\n');
      put(
        projectDir,
        '.claude/skills/artemis-workflow/references/tester.md',
        'Edited owned reference\n',
      );
      writeOutputs(projectDir, output);
      expect(runDoctor(projectDir).filter((check) => !check.ok)).toEqual([]);
      expect(userPaths.map((path) => readFileSync(join(projectDir, path), 'utf8'))).toEqual(
        originals,
      );
    });
  });
});

describe('AC-403: opt-out requires a complete adoption rollback', () => {
  it('refuses a legacy write with remaining inventory and performs no implicit deletion', () => {
    withProject(enabledConfig(), (projectDir) => {
      installEnabled(projectDir);
      saveConfig(projectDir, legacyConfig());
      const before = snapshot(projectDir);
      expectReported(projectDir, inventoryPath);
      expect(() => writeOutputs(projectDir, compile(legacyConfig(), inputs))).toThrow();
      expect(snapshot(projectDir)).toEqual(before);
    });
  });

  for (const tools of [['claude'], ['codex']]) {
    it(`reports discoverable ${tools[0]} leftovers even after the inventory was removed`, () => {
      withProject(enabledConfig(tools), (projectDir) => {
        installEnabled(projectDir, tools);
        saveConfig(projectDir, legacyConfig(tools));
        rmSync(join(projectDir, inventoryPath));
        const before = snapshot(projectDir);
        const failures = runDoctor(projectDir).filter((check) => !check.ok);
        expect(
          failures.some((check) => /workflow|artemis-/.test(`${check.name} ${check.detail}`)),
        ).toBe(true);
        expect(snapshot(projectDir)).toEqual(before);
      });
    });
  }

  it('restoring the adoption diff restores exact legacy bytes and keeps unrelated files', () => {
    withProject(legacyConfig(), (projectDir) => {
      const legacy = compile(legacyConfig(), inputs);
      writeOutputs(projectDir, legacy);
      const originalConfig = readFileSync(join(projectDir, '.athena/config.json'), 'utf8');
      saveConfig(projectDir, enabledConfig());
      const enabled = installEnabled(projectDir);
      put(projectDir, '.claude/agents/custom-owner.md', 'Added by owner after adoption\n');
      // Model reverting the adoption diff: remove only introduced files and restore
      // each pre-existing generated file, including conductor and instruction bodies.
      for (const path of Object.keys(enabled.files)) {
        if (!(path in legacy.files)) rmSync(join(projectDir, path));
      }
      for (const [path, contents] of Object.entries(legacy.files)) put(projectDir, path, contents);
      put(projectDir, '.athena/config.json', originalConfig);
      expect(runDoctor(projectDir).filter((check) => !check.ok)).toEqual([]);
      writeOutputs(projectDir, compile(legacyConfig(), inputs));
      for (const [path, contents] of Object.entries(legacy.files)) {
        expect(readFileSync(join(projectDir, path), 'utf8')).toBe(contents);
      }
      expect(existsSync(join(projectDir, inventoryPath))).toBe(false);
      expect(readFileSync(join(projectDir, '.claude/agents/custom-owner.md'), 'utf8')).toBe(
        'Added by owner after adoption\n',
      );
      expect(readFileSync(join(projectDir, 'notes/owner.txt'), 'utf8')).toBe(
        'Keep this user-owned file.\n',
      );
    });
  });
});
