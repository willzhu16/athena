import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const WORKFLOW = 'conversation-v1';
export const WORKFLOW_SKILL = 'artemis-workflow';
export const WORKFLOW_MANIFEST = '.athena/workflow-files.json';
const deliveryPath = '.athena/delivery.mjs';
const SKILL_MARKER = '# ATHENA-WORKFLOW conversation-v1';
export const WORKFLOW_ENTRY =
  '## Conversation workflow\nFor substantial work or improvement requests, load artemis-workflow: refine first, then delegate bounded tasks after approval. Skip trivial edits and explanation-only requests.';

const specialists = {
  'security-reviewer': 'Review access controls and sensitive data handling.',
  'architecture-reviewer': 'Challenge dependencies, data flow and rollback.',
  'performance-tester': 'Measure a user journey against its baseline.',
  'adversarial-tester': 'Find counterexamples to approved business rules.',
};
const newReferences = ['delivery', 'models', 'regressions'];

export const WORKFLOW_ROLES = {
  designer: 'Propose visual directions and interaction states from the product brief.',
  tester: 'Author business-behavior tests before feature implementation.',
  'ui-tester': 'Verify browser journeys, keyboard behavior, and visual results.',
  implementer: 'Implement an approved bounded task against its behavior tests.',
  reviewer: 'Independently check integrated changes and test expectations.',
  'business-analyst': 'Challenge ambiguous business rules before plan approval.',
  explainer: 'Explain verified behavior and its limits in a short owner-facing page.',
  ...specialists,
} as const;

export const WORKFLOW_REFERENCES = [
  'refiner',
  'orchestrator',
  ...Object.keys(WORKFLOW_ROLES),
  'artifacts',
  'style',
  'verification',
  'budget-and-resume',
  'learning',
  ...newReferences,
] as const;

export const workflowPathIssue = (
  projectDir: string,
  relative: string,
  checkedDirectories = new Set<string>(),
): string | null => {
  const segments = relative.split('/');
  let path = projectDir;
  for (const [index, segment] of segments.entries()) {
    path = join(path, segment);
    const parent = index < segments.length - 1;
    if (parent && checkedDirectories.has(path)) continue;
    let stat: ReturnType<typeof lstatSync>;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      return `cannot inspect workflow destination: ${relative}`;
    }
    if (stat.isSymbolicLink() || (parent ? !stat.isDirectory() : !stat.isFile())) {
      return `workflow destination conflict: ${relative}`;
    }
    if (parent) checkedDirectories.add(path);
  }
  return null;
};

export const workflowRemnants = (projectDir: string, legacySkills: readonly string[]): string[] => {
  const paths = [WORKFLOW_MANIFEST, deliveryPath];
  for (const name of legacySkills) {
    const relative = `.agents/skills/${name}/SKILL.md`;
    try {
      const frontmatter = readFileSync(join(projectDir, relative), 'utf8').match(
        /^---\r?\n([\s\S]*?)\r?\n---\r?\n/,
      )?.[1];
      if (frontmatter?.split(/\r?\n/).includes(SKILL_MARKER)) paths.push(relative);
    } catch {}
  }
  for (const root of ['.claude/skills', '.agents/skills']) {
    paths.push(`${root}/${WORKFLOW_SKILL}/SKILL.md`);
    paths.push(
      ...WORKFLOW_REFERENCES.map((name) => `${root}/${WORKFLOW_SKILL}/references/${name}.md`),
    );
  }
  for (const role of Object.keys(WORKFLOW_ROLES)) {
    paths.push(`.claude/agents/artemis-${role}.md`, `.codex/agents/artemis-${role}.toml`);
  }
  return paths.filter((path) => existsSync(join(projectDir, path)));
};

export const codexSkill = (name: string, source: string): string => {
  if (!source.startsWith('---\n')) throw new Error(`athena: skill ${name} needs frontmatter`);
  const end = source.indexOf('\n---', 4);
  if (end < 0) throw new Error(`athena: skill ${name} needs closing frontmatter`);
  const named = /^name:/m.test(source.slice(4, end))
    ? source
    : source.replace('---\n', `---\nname: ${name}\n`);
  return named.replace('---\n', `---\n${SKILL_MARKER}\n`);
};

export const workflowFiles = (
  tools: readonly string[],
  skillsDir: string,
  legacySkills: readonly string[],
): Record<string, string> => {
  const source = join(skillsDir, WORKFLOW_SKILL);
  const assets: Record<string, string> = {
    'SKILL.md': readFileSync(join(source, 'SKILL.md'), 'utf8'),
  };
  for (const name of WORKFLOW_REFERENCES) {
    assets[`references/${name}.md`] = readFileSync(
      join(source, 'references', `${name}.md`),
      'utf8',
    );
  }
  const files: Record<string, string> = {
    [deliveryPath]: readFileSync(join(source, 'delivery.mjs'), 'utf8'),
  };
  for (const tool of tools) {
    const skillRoot = tool === 'claude' ? '.claude/skills' : '.agents/skills';
    for (const [path, text] of Object.entries(assets))
      files[`${skillRoot}/${WORKFLOW_SKILL}/${path}`] = text;
    for (const [role, description] of Object.entries(WORKFLOW_ROLES)) {
      const name = `artemis-${role}`;
      const body = assets[`references/${role}.md`].trim();
      const instructions = `Follow the repo guidance and your bounded task packet. Read ${skillRoot}/${WORKFLOW_SKILL}/SKILL.md and only relevant references. Do not delegate further.\n\n${body}`;
      if (tool === 'claude') {
        files[`.claude/agents/${name}.md`] =
          `---\nname: ${name}\ndescription: ${description}\n---\n\n${instructions}\n`;
      } else {
        files[`.codex/agents/${name}.toml`] =
          `name = ${JSON.stringify(name)}\ndescription = ${JSON.stringify(description)}\ndeveloper_instructions = ${JSON.stringify(instructions)}\n`;
      }
    }
    if (tool === 'claude') {
      files['.claude/commands/conductor.md'] =
        '---\ndescription: Refine an idea and coordinate approved delivery with Artemis.\n---\n\nRead .claude/skills/artemis-workflow/SKILL.md. Preserve existing approvals; refine unresolved intent, then orchestrate bounded tasks.\n';
    } else {
      for (const name of legacySkills) {
        files[`.agents/skills/${name}/SKILL.md`] = codexSkill(
          name,
          readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8'),
        );
      }
    }
  }
  files[WORKFLOW_MANIFEST] =
    `${JSON.stringify({ schemaVersion: 1, files: [...Object.keys(files), WORKFLOW_MANIFEST].sort() }, null, 2)}\n`;
  return files;
};

const addedPaths = new Set([
  deliveryPath,
  ...Object.keys(specialists).flatMap((role) => [
    `.claude/agents/artemis-${role}.md`,
    `.codex/agents/artemis-${role}.toml`,
  ]),
  ...[...Object.keys(specialists), ...newReferences].flatMap((name) => [
    `.claude/skills/${WORKFLOW_SKILL}/references/${name}.md`,
    `.agents/skills/${WORKFLOW_SKILL}/references/${name}.md`,
  ]),
]);

export const workflowInventory = (source: string, expected: readonly string[]): string[] => {
  let inventory: { schemaVersion?: unknown; files?: unknown };
  try {
    inventory = JSON.parse(source);
  } catch {
    throw new Error('athena: invalid workflow ownership inventory');
  }
  const current = [...expected].sort();
  const previous = current.filter((path) => !addedPaths.has(path));
  if (
    inventory === null ||
    inventory.schemaVersion !== 1 ||
    !Array.isArray(inventory.files) ||
    inventory.files.some((path) => typeof path !== 'string') ||
    ![current, previous].some((files) => JSON.stringify(inventory.files) === JSON.stringify(files))
  ) {
    throw new Error(
      'athena: workflow ownership inventory does not match configured outputs; restore adoption or rollback',
    );
  }
  return inventory.files;
};
