import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AthenaConfig,
  buildBody,
  COMMANDS,
  codexProfileFor,
  codexRulesFor,
  HOOKS,
  KNOWN_TIERS,
  SETTINGS_PROFILE,
  SKILLS,
  settingsProfileFor,
} from './compile.ts';
import { WORKFLOW_ENTRY, WORKFLOW_REFERENCES, WORKFLOW_ROLES, WORKFLOW_SKILL } from './workflow.ts';

/**
 * `athena harness-lint`: measures and tests the harness itself, rather than a repo that
 * consumes it. compile answers "what do agents read" and doctor answers "is this repo
 * current"; neither answers "are the rules coherent, and what do they cost". Every check
 * here is deterministic and offline — no agent, no network, no API spend — so it can run
 * in the same gate as the unit tests.
 *
 * Three things it exists to catch: rules and permission profiles silently disagreeing, the
 * compiled bundle growing without anyone pricing it, and the same rule stated twice.
 */

export interface Finding {
  name: string;
  ok: boolean;
  detail: string;
}

export interface BundleCost {
  stack: string;
  targets: string[];
  chars: number;
  lines: number;
  estimatedTokens: number;
}

export interface Echo {
  line: string;
  layers: string[];
}

export interface CoherenceClaim {
  command: string;
  statedIn: string[];
  enforcement: 'denied' | 'advisory';
  deniedIn?: string[];
  reason?: string;
}

export interface AcknowledgedDeny {
  profile: string;
  rule: string;
  reason: string;
}

export interface CoherenceFile {
  note?: string;
  claims: CoherenceClaim[];
  acknowledgedUnsoundDenies: AcknowledgedDeny[];
}

export interface HookHandler {
  type: string;
  command: string;
  timeout?: number;
}

/** One hook event's entries. Stop takes no matcher, so the handlers hang off the entry. */
export interface HookEntry {
  matcher?: string;
  hooks: HookHandler[];
}

export interface PermissionProfile {
  permissions: {
    allow: string[];
    deny: string[];
  };
  /** Optional so a profile predating hooks still parses as a valid profile. */
  hooks?: Record<string, HookEntry[]>;
}

export interface HarnessReport {
  findings: Finding[];
  costs: BundleCost[];
  commandCosts: CommandCost[];
  echoes: Echo[];
  commandEchoes: Echo[];
  unclaimedDenies: string[];
  scorecard: Scorecard | null;
}

/** Applies to the largest supported layer combination. Budget changes require a new scorecard. */
export const BUNDLE_TOKEN_BUDGET = 3900;

/** Cheap offline stand-in for a real tokenizer — no dependency, consistent across runs. */
const CHARS_PER_TOKEN = 4;

/** Below this, a repeated line is boilerplate ("## Testing") rather than a duplicated rule. */
const MIN_DUPLICATE_LENGTH = 40;

/** The coherence manifest, alongside the profiles it describes. */
export const COHERENCE_FILE = 'coherence.json';

const estimateTokens = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN);

/** Layer filenames sharing a prefix, reduced to the config value that selects them. */
const discover = (instructionsDir: string, prefix: string): string[] =>
  readdirSync(instructionsDir)
    .filter((name) => name.startsWith(prefix) && name.endsWith('.md'))
    .map((name) => name.slice(prefix.length, -'.md'.length))
    .sort();

const subsetsOf = <T>(items: T[]): T[][] => {
  const result: T[][] = [[]];
  for (const item of items) {
    for (const subset of [...result]) {
      result.push([...subset, item]);
    }
  }
  return result;
};

interface Bundle {
  stack: string;
  targets: string[];
  body: string;
}

/** Every bundle a valid config can produce, so cost and duplication cover the real matrix. */
const bundles = (instructionsDir: string): Bundle[] => {
  const result: Bundle[] = [];
  for (const stack of discover(instructionsDir, '20-stack-')) {
    for (const targets of subsetsOf(discover(instructionsDir, '30-target-'))) {
      const config: AthenaConfig = { athenaVersion: 'v1', stack, targets, tools: ['claude'] };
      result.push({ stack, targets, body: buildBody(config, instructionsDir, '') });
    }
  }
  return result;
};

const label = (stack: string, targets: string[]): string =>
  `${stack}+${targets.length > 0 ? targets.join('+') : 'none'}`;

/** Price every shippable bundle. The project layer is excluded — each repo owns that. */
export const bundleCosts = (instructionsDir: string): BundleCost[] =>
  bundles(instructionsDir).map(({ stack, targets, body }) => ({
    stack,
    targets,
    chars: body.length,
    lines: body.split('\n').length,
    estimatedTokens: estimateTokens(body.length),
  }));

/** Hold the worst-case bundle to a budget, since that is what a two-target repo pays. */
export const budgetCheck = (costs: BundleCost[]): Finding => {
  if (costs.length === 0) {
    return { name: 'bundle budget', ok: false, detail: 'no bundles — instruction layers missing' };
  }
  const worst = costs.reduce((a, b) => (b.estimatedTokens > a.estimatedTokens ? b : a));
  const ok = worst.estimatedTokens <= BUNDLE_TOKEN_BUDGET;
  const summary = `worst case ${label(worst.stack, worst.targets)} ~${worst.estimatedTokens} tokens`;
  return {
    name: 'bundle budget',
    ok,
    detail: ok
      ? `${summary} (budget ${BUNDLE_TOKEN_BUDGET})`
      : `${summary} exceeds budget ${BUNDLE_TOKEN_BUDGET}`,
  };
};

const normalizeOnce = (line: string): string =>
  line
    .replace(/^[\s>]*(?:[-*+]|\d+\.)\s+/, '')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Strip list markers and inline emphasis so two spellings of one rule compare equal.
 *
 * Applied to a fixed point rather than once, because removing emphasis can expose a list
 * marker that was hidden underneath it: `_1. never force-push_` came out as
 * `1. never force-push` while its plain twin came out as `never force-push`, so the two
 * spellings of one rule did not compare equal and the duplicate went unreported. Found by
 * the idempotence property in properties.test.ts.
 *
 * Terminates: after the first pass no emphasis characters remain, so every later pass can
 * only shorten the line.
 */
export const normalizeLine = (line: string): string => {
  let current = normalizeOnce(line);
  let next = normalizeOnce(current);
  while (next !== current) {
    current = next;
    next = normalizeOnce(current);
  }
  return current;
};

const meaningfulLines = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .map(normalizeLine)
    .filter((line) => line.length >= MIN_DUPLICATE_LENGTH);

/** Normalized lines appearing more than once in the same text. */
export const duplicateLines = (text: string): string[] => {
  const counts = new Map<string, number>();
  for (const line of meaningfulLines(text)) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count > 1).map(([line]) => line);
};

/**
 * A rule repeated inside one bundle is paid for twice on every single request, so this is
 * a failure rather than a note.
 */
export const duplicateCheck = (instructionsDir: string): Finding => {
  const offenders = bundles(instructionsDir)
    .map(({ stack, targets, body }) => ({
      name: label(stack, targets),
      dupes: duplicateLines(body),
    }))
    .filter((bundle) => bundle.dupes.length > 0)
    .map((bundle) => `${bundle.name} (${bundle.dupes.length})`);
  return {
    name: 'bundle duplicates',
    ok: offenders.length === 0,
    detail:
      offenders.length === 0
        ? 'no rule line repeats inside any bundle'
        : `repeated rule lines in ${offenders.join(', ')}`,
  };
};

/**
 * The same rule in two layers. Usually deliberate (the ts and python layers mirror each
 * other) and harmless in the bundle, since only one loads — but it is the thing that goes
 * stale when one copy is edited, so it is reported rather than hidden.
 */
export const crossLayerEchoes = (instructionsDir: string): Echo[] => {
  const byLine = new Map<string, string[]>();
  const layers = readdirSync(instructionsDir)
    .filter((name) => name.endsWith('.md'))
    .sort();
  for (const name of layers) {
    for (const line of new Set(
      meaningfulLines(readFileSync(join(instructionsDir, name), 'utf8')),
    )) {
      byLine.set(line, [...(byLine.get(line) ?? []), name]);
    }
  }
  return [...byLine.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([line, names]) => ({ line, layers: names }));
};

export const readProfile = (permissionsDir: string, tier: string): PermissionProfile =>
  JSON.parse(
    readFileSync(join(permissionsDir, `${tier}.settings.json`), 'utf8'),
  ) as PermissionProfile;

const BASH_RULE = /^Bash\((.+?)(?::\*)?\)$/;

/** The command inside a `Bash(...)` permission rule; null for Read/Write/Edit rules. */
export const bashCommand = (rule: string): string | null => {
  const match = rule.match(BASH_RULE);
  return match ? match[1] : null;
};

/**
 * True when a deny pattern names a flag. Permission rules match on the leading text of a
 * command, so a flag written into the pattern is only caught in that exact position —
 * moving it after positional arguments can bypass the rule.
 */
export const isOrderSensitive = (command: string): boolean =>
  command.split(/\s+/).some((token) => token.startsWith('-'));

/** Deny rules in a profile that a reordered command can evade. */
export const unsoundDenies = (profile: PermissionProfile): string[] =>
  profile.permissions.deny.filter((rule) => {
    const command = bashCommand(rule);
    return command !== null && isOrderSensitive(command);
  });

const soundnessFinding = (
  tier: string,
  unsound: string[],
  acknowledged: AcknowledgedDeny[],
): Finding => {
  const known = acknowledged.filter((entry) => entry.profile === tier);
  const unlisted = unsound.filter((rule) => !known.some((entry) => entry.rule === rule));
  const stale = known.filter((entry) => !unsound.includes(entry.rule));
  const problems = [
    ...unlisted.map((rule) => `unacknowledged ${rule}`),
    ...stale.map((entry) => `stale acknowledgement ${entry.rule}`),
  ];
  return {
    name: `deny soundness (${tier})`,
    ok: problems.length === 0,
    detail:
      problems.length === 0
        ? `${unsound.length} order-sensitive deny rule(s), all acknowledged`
        : problems.join('; '),
  };
};

/** One finding per profile: every evadable deny must carry a written acknowledgement. */
export const denySoundnessChecks = (
  permissionsDir: string,
  acknowledged: AcknowledgedDeny[],
): Finding[] =>
  readdirSync(permissionsDir)
    .filter((name) => name.endsWith('.settings.json'))
    .map((name) => name.replace('.settings.json', ''))
    .sort()
    .map((tier) =>
      soundnessFinding(tier, unsoundDenies(readProfile(permissionsDir, tier)), acknowledged),
    );

const statesCommand = (instructionsDir: string, layer: string, command: string): boolean => {
  const path = join(instructionsDir, layer);
  return existsSync(path) && readFileSync(path, 'utf8').includes(command);
};

/**
 * Whether a tier blocks a command. A claim naming a tier with no profile on disk reports
 * as `missing` rather than throwing — like doctor, this tool reports and never crashes.
 */
/**
 * True when a broader command covers a more specific one. The trailing space is
 * load-bearing: without it `git push` reads as covering `git pushall`, which is a different
 * command entirely. Shared by the two places that ask this question so they cannot answer
 * it differently.
 */
const covers = (broader: string, command: string): boolean =>
  command === broader || command.startsWith(`${broader} `);

const denyState = (
  permissionsDir: string,
  tier: string,
  command: string,
): 'denied' | 'open' | 'missing' => {
  let profile: PermissionProfile;
  try {
    profile = readProfile(permissionsDir, tier);
  } catch {
    return 'missing';
  }
  // Claims describe command families, not one exact invocation. A narrower subcommand
  // or an exact-only deny cannot cover that family. Deliberately do not guess at complex
  // globs: this proves direct prefix coverage, not runtime isolation or all spellings.
  const denied = profile.permissions.deny.some((rule) => {
    if (rule === 'Bash' || rule === 'Bash(*)') return true;
    const prefix = rule.match(/^Bash\(([^*]+?)(?::\*| \*)\)$/)?.[1];
    return prefix !== undefined && covers(prefix, command);
  });
  return denied ? 'denied' : 'open';
};

const claimFinding = (
  claim: CoherenceClaim,
  instructionsDir: string,
  permissionsDir: string,
): Finding => {
  const name = `claim ${claim.command}`;
  if (!claim.command?.trim() || !Array.isArray(claim.statedIn) || claim.statedIn.length === 0) {
    return { name, ok: false, detail: 'claim needs a command and at least one source layer' };
  }
  const unstated = claim.statedIn.filter(
    (layer) => !statesCommand(instructionsDir, layer, claim.command),
  );
  if (unstated.length > 0) {
    return { name, ok: false, detail: `no longer stated in ${unstated.join(', ')}` };
  }
  if (claim.enforcement === 'advisory') {
    const ok = (claim.reason ?? '').trim().length > 0;
    return {
      name,
      ok,
      detail: ok
        ? 'advisory by design — stated, deliberately not walled'
        : 'advisory with no reason',
    };
  }
  const tiers = claim.deniedIn ?? [];
  if (claim.enforcement !== 'denied' || !Array.isArray(tiers) || tiers.length === 0) {
    return { name, ok: false, detail: 'denied claim needs at least one permission profile' };
  }
  const states = tiers.map((tier) => ({
    tier,
    state: denyState(permissionsDir, tier, claim.command),
  }));
  const tiersIn = (state: string): string[] =>
    states.filter((entry) => entry.state === state).map((entry) => entry.tier);
  const open = tiersIn('open');
  const missing = tiersIn('missing');
  const problems = [
    ...(open.length > 0 ? [`not denied in ${open.join(', ')}`] : []),
    ...(missing.length > 0 ? [`no profile on disk for ${missing.join(', ')}`] : []),
  ];
  return {
    name,
    ok: problems.length === 0,
    detail:
      problems.length === 0
        ? `stated; direct prefix denied in ${tiers.join(', ')}`
        : problems.join('; '),
  };
};

/** Assert both halves of every claim: the layer still says it, the profile still blocks it. */
export const claimChecks = (
  claims: CoherenceClaim[],
  instructionsDir: string,
  permissionsDir: string,
): Finding[] => claims.map((claim) => claimFinding(claim, instructionsDir, permissionsDir));

/**
 * Deny rules in the shipped profile that no claim explains. Not a failure — an agent
 * hitting an unexplained wall is a documentation gap, and this is the list of them.
 */
export const unclaimedDenies = (permissionsDir: string, claims: CoherenceClaim[]): string[] => {
  const tier = SETTINGS_PROFILE.replace('.settings.json', '');
  let profile: PermissionProfile;
  try {
    profile = readProfile(permissionsDir, tier);
  } catch {
    // Informational output only — a missing profile is already a failed claim check.
    return [];
  }
  return profile.permissions.deny.filter((rule) => {
    const command = bashCommand(rule);
    return command !== null && !claims.some((claim) => covers(claim.command, command));
  });
};

export const readCoherence = (permissionsDir: string): CoherenceFile => {
  const value = JSON.parse(readFileSync(join(permissionsDir, COHERENCE_FILE), 'utf8'));
  if (
    !value ||
    !Array.isArray(value.claims) ||
    value.claims.length === 0 ||
    !Array.isArray(value.acknowledgedUnsoundDenies)
  ) {
    throw new Error('manifest needs non-empty claims and an acknowledgedUnsoundDenies array');
  }
  const nonemptyStrings = (items: unknown): items is string[] =>
    Array.isArray(items) &&
    items.length > 0 &&
    items.every((item) => typeof item === 'string' && item.trim().length > 0);
  for (const claim of value.claims) {
    if (
      !claim ||
      typeof claim.command !== 'string' ||
      !claim.command.trim() ||
      !nonemptyStrings(claim.statedIn) ||
      (claim.enforcement !== 'denied' && claim.enforcement !== 'advisory') ||
      (claim.enforcement === 'denied' && !nonemptyStrings(claim.deniedIn)) ||
      (claim.enforcement === 'advisory' &&
        (typeof claim.reason !== 'string' || !claim.reason.trim()))
    ) {
      throw new Error(
        'invalid coherence claim: command, source layers and enforcement are required',
      );
    }
  }
  for (const entry of value.acknowledgedUnsoundDenies) {
    if (!entry || !nonemptyStrings([entry.profile, entry.rule, entry.reason])) {
      throw new Error('invalid deny acknowledgement: profile, rule and reason are required');
    }
  }
  return value as CoherenceFile;
};

/** A slash command copied verbatim into every claude repo, priced like a layer. */
export interface CommandCost {
  name: string;
  chars: number;
  lines: number;
  estimatedTokens: number;
}

/**
 * The committed scorecard. Cost and coverage were only ever visible to whoever ran the CLI,
 * so the bundle grew ~20% across three sessions unnoticed. Committing the numbers puts the
 * delta in the diff of every PR that moves them — the same trick compile uses with its
 * content hash, applied to the harness itself.
 */
export interface Scorecard {
  note: string;
  budget: { bundleTokens: number };
  bundles: {
    worstCase: { config: string; estimatedTokens: number };
    perConfig: Record<string, number>;
  };
  commands: Record<string, number>;
  /**
   * Priced in two halves on purpose. `alwaysOn` is what every request pays for the whole
   * skill surface — the descriptions — and is the number to watch. `onDemand` is what a
   * body costs only when something routes to it, which is the saving the mechanism exists
   * for. A single total would hide exactly the ratio worth knowing.
   */
  skills: {
    budgetTokens: number;
    alwaysOnTokens: number;
    onDemandTokens: Record<string, number>;
  };
  workflow: {
    entryTokens: number;
    roleMetadataTokens: number;
    combinedMetadataTokens: number;
    worstBundleTokens: number;
    referenceTokens: Record<string, number>;
  };
  coverage: {
    claims: number;
    advisoryClaims: number;
    acknowledgedUnsoundDenies: number;
    unclaimedDenies: number;
    crossLayerEchoes: number;
    commandEchoes: number;
  };
}

export const SCORECARD_FILE = 'harness-scorecard.json';

const SCORECARD_NOTE =
  'Generated by `pnpm harness-lint --write`. Committed so cost and coverage changes ' +
  'appear in the PR diff; harness-lint fails when it is stale.';

const commandFiles = (commandsDir: string): string[] =>
  existsSync(commandsDir)
    ? readdirSync(commandsDir)
        .filter((name) => name.endsWith('.md'))
        .sort()
    : [];

const readCommand = (commandsDir: string, name: string): string =>
  readFileSync(join(commandsDir, name), 'utf8');

/** Commands load on demand, not on every request, so they are reported and not budgeted. */
export const commandCosts = (commandsDir: string): CommandCost[] =>
  commandFiles(commandsDir).map((name) => {
    const body = readCommand(commandsDir, name);
    return {
      name,
      chars: body.length,
      lines: body.split('\n').length,
      estimatedTokens: estimateTokens(body.length),
    };
  });

/**
 * A command file COMMANDS does not list never ships; a listed file that does not exist
 * makes compile throw. Both stay silent until someone reaches for the command.
 */
export const commandsManifestCheck = (commandsDir: string): Finding => {
  const onDisk = commandFiles(commandsDir);
  const listed: string[] = [...COMMANDS];
  const orphans = onDisk.filter((name) => !listed.includes(name));
  const absent = listed.filter((name) => !onDisk.includes(name));
  const problems = [
    ...(orphans.length > 0 ? [`on disk but not in COMMANDS: ${orphans.join(', ')}`] : []),
    ...(absent.length > 0 ? [`in COMMANDS but not on disk: ${absent.join(', ')}`] : []),
  ];
  return {
    name: 'commands manifest',
    ok: problems.length === 0,
    detail:
      problems.length === 0 ? `${listed.length} command(s), all present` : problems.join('; '),
  };
};

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

/**
 * Claude Code takes a command's description from its frontmatter. A malformed block still
 * installs, so the command shows up unlabelled instead of failing.
 */
export const commandFrontmatterChecks = (commandsDir: string): Finding[] =>
  commandFiles(commandsDir).map((name) => {
    const match = readCommand(commandsDir, name).match(FRONTMATTER);
    if (!match) {
      return { name: `command ${name}`, ok: false, detail: 'no --- frontmatter block' };
    }
    const description = match[1].match(/^description:\s*(\S.*)$/m);
    if (!description) {
      return { name: `command ${name}`, ok: false, detail: 'frontmatter has no description' };
    }
    return { name: `command ${name}`, ok: true, detail: `described in ${match[1].length} chars` };
  });

/** A line repeated inside one command is waste with no upside, unlike a cross-file echo. */
export const commandDuplicateCheck = (commandsDir: string): Finding => {
  const offenders = commandFiles(commandsDir)
    .map((name) => ({ name, dupes: duplicateLines(readCommand(commandsDir, name)) }))
    .filter((entry) => entry.dupes.length > 0)
    .map((entry) => `${entry.name} (${entry.dupes.length})`);
  return {
    name: 'command duplicates',
    ok: offenders.length === 0,
    detail:
      offenders.length === 0
        ? 'no line repeats inside a command'
        : `repeated lines in ${offenders.join(', ')}`,
  };
};

/**
 * A command usually has a same-named process doc at the athena root. That doc must point at
 * the command, or the pair drifts — which is exactly what `conductor.md` currently asks a
 * human to prevent by hand ("Keep the two in step").
 */
export const commandCrossLinkCheck = (commandsDir: string): Finding => {
  const root = dirname(commandsDir);
  const dangling = commandFiles(commandsDir).filter((name) => {
    const doc = join(root, name);
    return existsSync(doc) && !readFileSync(doc, 'utf8').includes(`commands/${name}`);
  });
  return {
    name: 'command cross-links',
    ok: dangling.length === 0,
    detail:
      dangling.length === 0
        ? 'every process doc points at its shipped command'
        : `process doc never references its command: ${dangling.join(', ')}`,
  };
};

/** Hook scripts on disk, so the manifest is checked against reality rather than itself. */
const hookFiles = (hooksDir: string): string[] =>
  existsSync(hooksDir)
    ? readdirSync(hooksDir)
        .filter((name) => name.endsWith('.mjs'))
        .sort()
    : [];

/**
 * A hook file HOOKS does not list never ships; a listed file that does not exist makes
 * compile throw. Same silent pair as the commands manifest, same check.
 */
export const hooksManifestCheck = (hooksDir: string): Finding => {
  const onDisk = hookFiles(hooksDir);
  const listed: string[] = [...HOOKS];
  const orphans = onDisk.filter((name) => !listed.includes(name));
  const absent = listed.filter((name) => !onDisk.includes(name));
  const problems = [
    ...(orphans.length > 0 ? [`on disk but not in HOOKS: ${orphans.join(', ')}`] : []),
    ...(absent.length > 0 ? [`in HOOKS but not on disk: ${absent.join(', ')}`] : []),
  ];
  return {
    name: 'hooks manifest',
    ok: problems.length === 0,
    detail: problems.length === 0 ? `${listed.length} hook(s), all present` : problems.join('; '),
  };
};

/** Every command string configured across a profile's hook events, flattened. */
const configuredHookCommands = (profile: PermissionProfile): string[] =>
  Object.values(profile.hooks ?? {}).flatMap((entries) =>
    entries.flatMap((entry) => entry.hooks.map((handler) => handler.command)),
  );

/**
 * A shipped hook that no profile references is a dead script that reads like a gate — the
 * worst failure this repo has, because it looks exactly like enforcement while enforcing
 * nothing. Checked per tier, since a profile is the only thing that makes a hook run.
 */
export const hooksWiredCheck = (permissionsDir: string): Finding[] =>
  (KNOWN_TIERS as readonly number[]).map((tier) => {
    const name = `hooks wired t${tier}`;
    const file = settingsProfileFor(tier);
    let profile: PermissionProfile;
    try {
      profile = readProfile(permissionsDir, `t${tier}`);
    } catch (error) {
      // Report rather than throw, like every other profile reader here. An absent or
      // truncated file used to abort harnessLint mid-run, so one bad sync replaced the whole
      // report with a stack trace and hid every other finding behind it.
      const missing = !existsSync(join(permissionsDir, file));
      return {
        name,
        ok: false,
        detail: missing
          ? `no profile on disk for t${tier}`
          : `cannot read ${file}: ${(error as Error).message}`,
      };
    }
    const commands = configuredHookCommands(profile);
    const unreferenced = [...HOOKS].filter(
      (hook) => !commands.some((command) => command.includes(`.claude/hooks/${hook}`)),
    );
    return {
      name,
      ok: unreferenced.length === 0,
      detail:
        unreferenced.length === 0
          ? `every hook is referenced by the t${tier} profile`
          : `shipped but never run under t${tier}: ${unreferenced.join(', ')}`,
    };
  });

/** Skill directories on disk, so the manifest is checked against reality rather than itself. */
const skillDirs = (skillsDir: string): string[] =>
  existsSync(skillsDir)
    ? readdirSync(skillsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];

const readSkill = (skillsDir: string, name: string): string =>
  readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');

/**
 * Ceiling on the combined skill descriptions. This is the number that matters: descriptions
 * are preloaded on every request, bodies are not, so the whole point of moving procedure into
 * a skill is defeated if the descriptions grow like a layer. Deliberately far tighter than
 * the bundle budget, because this is the always-on cost of the on-demand mechanism.
 */
export const SKILL_DESCRIPTION_BUDGET = 400;
export const HARNESS_SKILLS = [...SKILLS, WORKFLOW_SKILL];

/** The `description:` line of a skill, or null when the frontmatter is missing or unlabelled. */
export const skillDescription = (source: string): string | null => {
  const match = source.match(FRONTMATTER);
  if (!match) {
    return null;
  }
  const described = match[1].match(/^description:\s*(\S.*)$/m);
  return described ? described[1].trim() : null;
};

/**
 * A skill with no description never loads. Claude Code routes on the description alone, so an
 * absent one is not a cosmetic gap: the body ships and is unreachable, which reads in a diff
 * exactly like a skill that works.
 */
export const skillFrontmatterChecks = (skillsDir: string): Finding[] =>
  skillDirs(skillsDir).map((name) => {
    const description = skillDescription(readSkill(skillsDir, name));
    if (description === null) {
      return { name: `skill ${name}`, ok: false, detail: 'no description in frontmatter' };
    }
    return { name: `skill ${name}`, ok: true, detail: `routes on ${description.length} chars` };
  });

/** A skill directory SKILLS does not list never ships; a listed one absent makes compile throw. */
export const skillsManifestCheck = (skillsDir: string): Finding => {
  const onDisk = skillDirs(skillsDir);
  const listed: string[] = HARNESS_SKILLS;
  const orphans = onDisk.filter((name) => !listed.includes(name));
  const absent = listed.filter((name) => !onDisk.includes(name));
  const problems = [
    ...(orphans.length > 0 ? [`on disk but not in SKILLS: ${orphans.join(', ')}`] : []),
    ...(absent.length > 0 ? [`in SKILLS but not on disk: ${absent.join(', ')}`] : []),
  ];
  return {
    name: 'skills manifest',
    ok: problems.length === 0,
    detail: problems.length === 0 ? `${listed.length} skill(s), all present` : problems.join('; '),
  };
};

/** Always-on cost of the skill surface: the descriptions, never the bodies. */
export const skillDescriptionCost = (skillsDir: string): number =>
  skillDirs(skillsDir).reduce(
    (total, name) =>
      total + estimateTokens((skillDescription(readSkill(skillsDir, name)) ?? '').length),
    0,
  );

export const skillBudgetCheck = (skillsDir: string): Finding => {
  const cost = skillDescriptionCost(skillsDir);
  const ok = cost <= SKILL_DESCRIPTION_BUDGET;
  return {
    name: 'skill descriptions',
    ok,
    detail: ok
      ? `~${cost} always-on tokens (budget ${SKILL_DESCRIPTION_BUDGET})`
      : `~${cost} always-on tokens exceeds budget ${SKILL_DESCRIPTION_BUDGET}`,
  };
};

const roleMetadataTokens = (): number =>
  estimateTokens(
    Object.entries(WORKFLOW_ROLES)
      .map(([name, description]) => `artemis-${name}\n${description}`)
      .join('\n').length,
  );

const workflowCosts = (costs: BundleCost[]): BundleCost[] =>
  costs.map((cost) => ({
    ...cost,
    chars: cost.chars + WORKFLOW_ENTRY.length + 2,
    lines: cost.lines + WORKFLOW_ENTRY.split('\n').length + 1,
    estimatedTokens: estimateTokens(cost.chars + WORKFLOW_ENTRY.length + 2),
  }));

export const workflowChecks = (costs: BundleCost[], skillsDir: string): Finding[] => {
  const metadata = skillDescriptionCost(skillsDir) + roleMetadataTokens();
  const findings: Finding[] = [
    { ...budgetCheck(workflowCosts(costs)), name: 'workflow bundle budget' },
    {
      name: 'workflow metadata budget',
      ok: metadata <= SKILL_DESCRIPTION_BUDGET,
      detail: `~${metadata} skill-description and role-metadata tokens (budget ${SKILL_DESCRIPTION_BUDGET})`,
    },
  ];
  try {
    const source = join(skillsDir, WORKFLOW_SKILL);
    const names = readdirSync(join(source, 'references')).sort();
    const expected = WORKFLOW_REFERENCES.map((name) => `${name}.md`).sort();
    const entry = readFileSync(join(source, 'SKILL.md'), 'utf8');
    const links = [...entry.matchAll(/\]\((references\/[^)]+)\)/g)].map((match) => match[1]);
    const reachable = expected.every((name) => links.includes(`references/${name}`));
    const resolves = links.every((path) => expected.includes(path.slice('references/'.length)));
    const present = expected.every(
      (name) => readFileSync(join(source, 'references', name), 'utf8').trim().length > 0,
    );
    const ok =
      JSON.stringify(names) === JSON.stringify(expected) && reachable && resolves && present;
    findings.push({
      name: 'workflow references',
      ok,
      detail: ok
        ? 'all canonical references are present and reachable'
        : 'reference manifest, links, or contents differ',
    });
  } catch (error) {
    findings.push({ name: 'workflow references', ok: false, detail: (error as Error).message });
  }
  return findings;
};

/** Content words of a description, for comparing what two skills claim to cover. */
const claimWords = (description: string): Set<string> =>
  new Set(
    normalizeLine(description)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3),
  );

/**
 * Above this share of shared content words, two descriptions are describing the same
 * capability and routing between them is a coin flip.
 */
const AMBIGUITY_THRESHOLD = 0.6;

/**
 * Two skills whose descriptions overlap heavily are a measured failure class, not a style
 * nit: the router picks between them on wording alone, so whichever it picks is arbitrary
 * and the other may as well not exist. Reported per pair, because the fix is to sharpen one
 * description against the other rather than to shorten either.
 */
export const skillAmbiguityCheck = (skillsDir: string): Finding => {
  const described = skillDirs(skillsDir)
    .map((name) => ({
      name,
      words: claimWords(skillDescription(readSkill(skillsDir, name)) ?? ''),
    }))
    .filter((entry) => entry.words.size > 0);
  const collisions: string[] = [];
  for (let first = 0; first < described.length; first++) {
    for (let second = first + 1; second < described.length; second++) {
      const a = described[first];
      const b = described[second];
      const shared = [...a.words].filter((word) => b.words.has(word)).length;
      const overlap = shared / Math.min(a.words.size, b.words.size);
      if (overlap > AMBIGUITY_THRESHOLD) {
        collisions.push(`${a.name} vs ${b.name} (${Math.round(overlap * 100)}% shared)`);
      }
    }
  }
  return {
    name: 'skill ambiguity',
    ok: collisions.length === 0,
    detail:
      collisions.length === 0
        ? `${described.length} skill(s), each claiming distinct ground`
        : `descriptions overlap, so routing is arbitrary: ${collisions.join('; ')}`,
  };
};

/** The committed record of how tight each quality number has ever been. */
export const RATCHET_FILE = 'ratchet.json';

/** Shared by vitest and the ratchet, so the enforced number and the recorded one are one value. */
export const COVERAGE_THRESHOLDS_FILE = 'coverage-thresholds.json';

export interface RatchetFloor {
  /** `floor` means higher is stricter; `ceiling` means lower is stricter. */
  direction: 'floor' | 'ceiling';
  tightest: number;
  source: string;
  why?: string;
}

/**
 * Deliberate permission to loosen one number. Every field is required: an override with no
 * reason is indistinguishable from someone editing a config to get a red build green, which
 * is the exact move this file exists to make visible.
 */
export interface RatchetOverride {
  floor: string;
  to: number;
  date: string;
  reason: string;
  approvedBy: string;
}

export interface RatchetFile {
  note?: string;
  floors: Record<string, RatchetFloor>;
  overrides: RatchetOverride[];
}

/** A present, non-blank string. Missing and whitespace-only both count as absent. */
const filledIn = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

/**
 * Read the record, validated the way `readCoherence` validates its manifest. The shapes
 * rejected here are the ones that leave the ratchet looking installed while holding nothing:
 * an empty `floors` map produces zero findings and a green run with every number unguarded,
 * and a non-list `overrides` survives until the first loosening and then throws `.find` out
 * of the whole report. A gate with nothing to check has not passed, it has not run.
 */
export const readRatchet = (athenaRoot: string): RatchetFile => {
  const parsed = JSON.parse(readFileSync(join(athenaRoot, RATCHET_FILE), 'utf8')) as RatchetFile;
  if (parsed.floors === undefined || parsed.overrides === undefined) {
    throw new Error(`${RATCHET_FILE} needs both "floors" and "overrides"`);
  }
  if (!Array.isArray(parsed.overrides)) {
    throw new Error(`${RATCHET_FILE} "overrides" must be a list`);
  }
  const names = Object.keys(parsed.floors);
  if (Array.isArray(parsed.floors) || names.length === 0) {
    throw new Error(`${RATCHET_FILE} "floors" must be a non-empty object`);
  }
  for (const name of names) {
    const floor = parsed.floors[name];
    if (!floor || (floor.direction !== 'floor' && floor.direction !== 'ceiling')) {
      throw new Error(`${RATCHET_FILE} floor "${name}" needs a direction of floor or ceiling`);
    }
    if (typeof floor.tightest !== 'number' || Number.isNaN(floor.tightest)) {
      throw new Error(`${RATCHET_FILE} floor "${name}" needs a numeric "tightest"`);
    }
    if (!filledIn(floor.source)) {
      throw new Error(`${RATCHET_FILE} floor "${name}" must name the config it reads`);
    }
  }
  return parsed;
};

/** True when `value` is at least as strict as `tightest`, given which way the number runs. */
export const isAtLeastAsTight = (floor: RatchetFloor, value: number): boolean =>
  floor.direction === 'ceiling' ? value <= floor.tightest : value >= floor.tightest;

/** The live value of each ratcheted number, read from the config that actually enforces it. */
export const liveFloors = (athenaRoot: string): Record<string, number> => {
  /**
   * A config that will not parse yields no numbers rather than an exception. `ratchetChecks`
   * already reports an unreadable floor as a failure, and that branch is the honest outcome:
   * throwing here would take the whole report down, hiding every other finding behind one
   * missing file. Same rule doctor follows — report, never crash.
   */
  const readConfig = (name: string): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(join(athenaRoot, name), 'utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const stryker = readConfig('stryker.config.json') as { thresholds?: { break?: number } };
  const coverage = readConfig(COVERAGE_THRESHOLDS_FILE) as Record<string, number>;
  return {
    bundleTokens: BUNDLE_TOKEN_BUDGET,
    mutationBreak: stryker.thresholds?.break ?? Number.NaN,
    coverageLines: coverage.lines ?? Number.NaN,
    coverageFunctions: coverage.functions ?? Number.NaN,
    coverageStatements: coverage.statements ?? Number.NaN,
    coverageBranches: coverage.branches ?? Number.NaN,
  };
};

/**
 * One finding per ratcheted number. A loosening is not forbidden — sometimes a floor was set
 * on a lucky measurement and has to come down — but it cannot happen quietly. The override
 * has to name the exact value, carry a date, a reason and an approver, and it lands in the
 * diff where a reviewer sees it.
 *
 * Matching on the exact value is what stops an override becoming a standing exemption: move
 * the number again and the old permission no longer covers it.
 */
export const ratchetChecks = (ratchet: RatchetFile, live: Record<string, number>): Finding[] =>
  Object.entries(ratchet.floors).map(([name, floor]) => {
    const value = live[name];
    if (value === undefined || Number.isNaN(value)) {
      return { name: `ratchet ${name}`, ok: false, detail: `cannot read ${floor.source}` };
    }
    if (isAtLeastAsTight(floor, value)) {
      const moved = value !== floor.tightest;
      return {
        name: `ratchet ${name}`,
        ok: true,
        detail: moved
          ? `${value} is tighter than the recorded ${floor.tightest} — run --write to click it`
          : `${value} holds at its tightest`,
      };
    }
    // `filledIn`, not `!== ''`: an override with these fields simply absent compared unequal
    // to the empty string and sailed through, and the report then read "by override
    // (2026-09-24, undefined): undefined" while passing. An unsigned permission slip is the
    // move this record exists to make visible, so absent and blank are both refused.
    const override = ratchet.overrides.find(
      (entry) =>
        entry.floor === name &&
        entry.to === value &&
        filledIn(entry.date) &&
        filledIn(entry.reason) &&
        filledIn(entry.approvedBy),
    );
    if (override) {
      return {
        name: `ratchet ${name}`,
        ok: true,
        detail: `loosened ${floor.tightest} -> ${value} by override (${override.date}, ${override.approvedBy}): ${override.reason}`,
      };
    }
    return {
      name: `ratchet ${name}`,
      ok: false,
      detail: `${value} is looser than the recorded ${floor.tightest} with no approved override — add one to ${RATCHET_FILE} or restore the value`,
    };
  });

/**
 * The ratchet's findings, with the read of the record guarded. `liveFloors` already degrades
 * to NaN rather than throwing, and `readRatchet` beside it did not, so a missing or malformed
 * `ratchet.json` replaced the entire report with a stack trace — the one file whose job is to
 * make a weakening visible, failing in the way that shows least.
 */
export const ratchetFindings = (athenaRoot: string): Finding[] => {
  let ratchet: RatchetFile;
  try {
    ratchet = readRatchet(athenaRoot);
  } catch (error) {
    return [
      {
        name: 'ratchet',
        ok: false,
        detail: `unreadable ${RATCHET_FILE}: ${(error as Error).message}`,
      },
    ];
  }
  return ratchetChecks(ratchet, liveFloors(athenaRoot));
};

/**
 * The record after a run: each floor clicks to the live value when that is tighter, never the
 * other way. Pure, so `--write` is the only thing that touches disk.
 */
export const tightenedRatchet = (
  ratchet: RatchetFile,
  live: Record<string, number>,
): RatchetFile => {
  const floors: Record<string, RatchetFloor> = {};
  for (const [name, floor] of Object.entries(ratchet.floors)) {
    const value = live[name];
    const tighter = value !== undefined && !Number.isNaN(value) && isAtLeastAsTight(floor, value);
    floors[name] = tighter ? { ...floor, tightest: value } : floor;
  }
  return { ...ratchet, floors };
};

/** Lines a command shares with an instruction layer: not waste, but they drift in pairs. */
export const commandEchoes = (instructionsDir: string, commandsDir: string): Echo[] => {
  const byLine = new Map<string, string[]>();
  for (const layer of readdirSync(instructionsDir)
    .filter((name) => name.endsWith('.md'))
    .sort()) {
    for (const line of new Set(
      meaningfulLines(readFileSync(join(instructionsDir, layer), 'utf8')),
    )) {
      byLine.set(line, [...(byLine.get(line) ?? []), layer]);
    }
  }
  const echoes: Echo[] = [];
  for (const name of commandFiles(commandsDir)) {
    for (const line of new Set(meaningfulLines(readCommand(commandsDir, name)))) {
      const layers = byLine.get(line);
      if (layers !== undefined) {
        echoes.push({ line, layers: [`commands/${name}`, ...layers] });
      }
    }
  }
  return echoes;
};

/**
 * t1 denies reading secret files; the Codex profile must deny the same ones. The two
 * formats cannot be compared field by field — Codex has no per-command deny list at all —
 * so this asserts the one thing both schemas can express, rather than pretending the
 * command half maps across. See permissions/README.md.
 */
export const codexSecretsCheck = (permissionsDir: string): Finding[] =>
  (KNOWN_TIERS as readonly number[]).map((tier) => {
    const name = `codex t${tier} secret denials`;
    const claudeProfile = settingsProfileFor(tier);
    const codexProfile = codexProfileFor(tier);
    if (!existsSync(join(permissionsDir, claudeProfile))) {
      // No claude profile for this tier means the tier does not ship; nothing to pair.
      return { name, ok: true, detail: `tier ${tier} ships no profile` };
    }
    const codexRules = codexRulesFor(tier);
    const missing = [codexProfile, codexRules].filter(
      (file) => !existsSync(join(permissionsDir, file)),
    );
    if (missing.length > 0) {
      // Both halves or neither: Codex splits file access and command policy across two
      // files, so a tier shipping only one of them enforces half of what it promises.
      return {
        name,
        ok: false,
        detail: `${claudeProfile} exists but ${missing.join(' and ')} does not`,
      };
    }
    const codexLines = readFileSync(join(permissionsDir, codexProfile), 'utf8').split('\n');
    let claude: PermissionProfile;
    try {
      claude = readProfile(permissionsDir, `t${tier}`);
    } catch (error) {
      return {
        name,
        ok: false,
        detail: `cannot read ${claudeProfile}: ${(error as Error).message}`,
      };
    }
    // Plain string matching on purpose. Turning a TOML glob into a regex means escaping `**`
    // into a pattern language it does not belong to, which is how this check got its first
    // bug; the profiles are a few lines long and a literal comparison cannot misfire.
    const claudeDenies = (needle: string): boolean =>
      claude.permissions.deny.some((rule) => rule.includes(needle));
    const codexDenies = (needle: string): boolean =>
      codexLines.some((line) => line.includes(needle) && line.includes('"deny"'));
    // t0 denies the edit tools wholesale rather than naming secret paths, so its secret
    // denials are asserted directly instead of against the claude list.
    const wanted =
      tier === 0 ? ['secrets/**', '.env'] : ['secrets/**', '.env'].filter(claudeDenies);
    const gaps = wanted.filter((needle) => !codexDenies(needle));
    return {
      name,
      ok: gaps.length === 0,
      detail:
        gaps.length === 0
          ? `${codexProfile} denies ${wanted.join(', ') || 'nothing required'}`
          : `${codexProfile} does not deny: ${gaps.join(', ')}`,
    };
  });

/** Assemble the committed numbers. Ordering is fixed so the serialization is stable. */
export const buildScorecard = (
  costs: BundleCost[],
  commands: CommandCost[],
  coherence: CoherenceFile,
  unclaimed: string[],
  layerEchoes: Echo[],
  cmdEchoes: Echo[],
  skillsDir: string,
): Scorecard => {
  const worst = costs.reduce((a, b) => (b.estimatedTokens > a.estimatedTokens ? b : a));
  const perConfig: Record<string, number> = {};
  for (const cost of costs) {
    perConfig[label(cost.stack, cost.targets)] = cost.estimatedTokens;
  }
  const commandTokens: Record<string, number> = {};
  for (const command of commands) {
    commandTokens[command.name] = command.estimatedTokens;
  }
  const skillBodies: Record<string, number> = {};
  for (const name of skillDirs(skillsDir)) {
    skillBodies[name] = estimateTokens(readSkill(skillsDir, name).length);
  }
  const referenceTokens: Record<string, number> = {};
  for (const name of WORKFLOW_REFERENCES) {
    const path = join(skillsDir, WORKFLOW_SKILL, 'references', `${name}.md`);
    try {
      referenceTokens[name] = estimateTokens(readFileSync(path, 'utf8').length);
    } catch {
      referenceTokens[name] = 0;
    }
  }
  return {
    note: SCORECARD_NOTE,
    budget: { bundleTokens: BUNDLE_TOKEN_BUDGET },
    bundles: {
      worstCase: {
        config: label(worst.stack, worst.targets),
        estimatedTokens: worst.estimatedTokens,
      },
      perConfig,
    },
    commands: commandTokens,
    skills: {
      budgetTokens: SKILL_DESCRIPTION_BUDGET,
      alwaysOnTokens: skillDescriptionCost(skillsDir),
      onDemandTokens: skillBodies,
    },
    workflow: {
      entryTokens: estimateTokens(WORKFLOW_ENTRY.length + 2),
      roleMetadataTokens: roleMetadataTokens(),
      combinedMetadataTokens: skillDescriptionCost(skillsDir) + roleMetadataTokens(),
      worstBundleTokens: Math.max(...workflowCosts(costs).map((cost) => cost.estimatedTokens)),
      referenceTokens,
    },
    coverage: {
      claims: coherence.claims.length,
      advisoryClaims: coherence.claims.filter((claim) => claim.enforcement === 'advisory').length,
      acknowledgedUnsoundDenies: coherence.acknowledgedUnsoundDenies.length,
      unclaimedDenies: unclaimed.length,
      crossLayerEchoes: layerEchoes.length,
      commandEchoes: cmdEchoes.length,
    },
  };
};

export const serializeScorecard = (scorecard: Scorecard): string =>
  `${JSON.stringify(scorecard, null, 2)}\n`;

/** Compare the committed scorecard to the freshly measured one, the way doctor compares files. */
export const scorecardCheck = (athenaRoot: string, scorecard: Scorecard): Finding => {
  const path = join(athenaRoot, SCORECARD_FILE);
  const expected = serializeScorecard(scorecard);
  if (!existsSync(path)) {
    return {
      name: SCORECARD_FILE,
      ok: false,
      detail: 'missing — run `pnpm harness-lint --write`',
    };
  }
  const actual = readFileSync(path, 'utf8');
  const ok = actual === expected;
  return {
    name: SCORECARD_FILE,
    ok,
    detail: ok
      ? `current (worst bundle ${scorecard.bundles.worstCase.estimatedTokens} tokens)`
      : 'stale — run `pnpm harness-lint --write` and commit the diff',
  };
};

/** Run every harness check. Pure reporting: a broken manifest fails a check, never throws. */
export const harnessLint = (
  instructionsDir: string,
  permissionsDir: string,
  commandsDir?: string,
  hooksDir?: string,
  skillsDir?: string,
): HarnessReport => {
  const athenaRoot = dirname(fileURLToPath(import.meta.url));
  const resolvedCommandsDir = commandsDir ?? join(athenaRoot, 'commands');
  const resolvedHooksDir = hooksDir ?? join(athenaRoot, 'hooks');
  const resolvedSkillsDir = skillsDir ?? join(athenaRoot, 'skills');
  let coherence: CoherenceFile;
  try {
    coherence = readCoherence(permissionsDir);
  } catch (error) {
    const detail = `unreadable ${COHERENCE_FILE}: ${(error as Error).message}`;
    return {
      findings: [{ name: 'coherence', ok: false, detail }],
      costs: [],
      commandCosts: [],
      echoes: [],
      commandEchoes: [],
      unclaimedDenies: [],
      scorecard: null,
    };
  }
  const costs = bundleCosts(instructionsDir);
  const commands = commandCosts(resolvedCommandsDir);
  const layerEchoes = crossLayerEchoes(instructionsDir);
  const cmdEchoes = commandEchoes(instructionsDir, resolvedCommandsDir);
  const unclaimed = unclaimedDenies(permissionsDir, coherence.claims);
  const scorecard = buildScorecard(
    costs,
    commands,
    coherence,
    unclaimed,
    layerEchoes,
    cmdEchoes,
    resolvedSkillsDir,
  );
  return {
    findings: [
      ...claimChecks(coherence.claims, instructionsDir, permissionsDir),
      ...denySoundnessChecks(permissionsDir, coherence.acknowledgedUnsoundDenies),
      budgetCheck(costs),
      duplicateCheck(instructionsDir),
      commandsManifestCheck(resolvedCommandsDir),
      ...commandFrontmatterChecks(resolvedCommandsDir),
      commandDuplicateCheck(resolvedCommandsDir),
      commandCrossLinkCheck(resolvedCommandsDir),
      hooksManifestCheck(resolvedHooksDir),
      skillsManifestCheck(resolvedSkillsDir),
      ...skillFrontmatterChecks(resolvedSkillsDir),
      skillBudgetCheck(resolvedSkillsDir),
      skillAmbiguityCheck(resolvedSkillsDir),
      ...workflowChecks(costs, resolvedSkillsDir),
      ...hooksWiredCheck(permissionsDir),
      ...codexSecretsCheck(permissionsDir),
      ...ratchetFindings(athenaRoot),
      scorecardCheck(dirname(resolvedCommandsDir), scorecard),
    ],
    costs,
    commandCosts: commands,
    echoes: layerEchoes,
    commandEchoes: cmdEchoes,
    unclaimedDenies: unclaimed,
    scorecard,
  };
};

/** Write the measured scorecard. The only thing in this module that touches the disk. */
/**
 * Everything `--write` puts on disk, in one place and taking the root as an argument.
 *
 * Extracted from `main` for the same reason `anyFailed` was: `main` resolves its own
 * directory from `import.meta.url`, which no test can redirect, so the write path could only
 * ever be exercised by writing athena's own committed files. Here it runs against a scratch
 * directory, and the ratchet's one-way rule is covered rather than merely asserted.
 */
export const writeHarnessArtifacts = (athenaRoot: string, scorecard: Scorecard): string[] => {
  const written = [writeScorecard(athenaRoot, scorecard)];
  try {
    // Clicks in the same breath, and only ever tighter. There is deliberately no flag that
    // loosens it: that path is an override entry the owner approves, so it arrives as a
    // reviewable diff rather than as a command anyone can run.
    written.push(
      writeRatchet(athenaRoot, tightenedRatchet(readRatchet(athenaRoot), liveFloors(athenaRoot))),
    );
  } catch {
    // Safe to ignore here, and deliberately not silent: a record that will not parse cannot
    // be clicked, and the report `main` prints straight after carries the failed `ratchet`
    // finding that names the reason. Throwing instead would kill `--write` before it printed
    // the one line telling whoever ran it what to fix.
  }
  return written;
};

/** Persist the clicked ratchet. Paired with `tightenedRatchet`, which is where the rule lives. */
export const writeRatchet = (athenaRoot: string, ratchet: RatchetFile): string => {
  const path = join(athenaRoot, RATCHET_FILE);
  writeFileSync(path, `${JSON.stringify(ratchet, null, 2)}\n`);
  return path;
};

export const writeScorecard = (athenaRoot: string, scorecard: Scorecard): string => {
  const path = join(athenaRoot, SCORECARD_FILE);
  writeFileSync(path, serializeScorecard(scorecard));
  return path;
};

/**
 * The CLI's verdict. Exported because it is the enforcement: `main` runs only against
 * athena's own layers, so this rule is the one part of the exit path a test can reach.
 */
export const anyFailed = (findings: Finding[]): boolean => findings.some((finding) => !finding.ok);

export const printReport = (report: HarnessReport): void => {
  for (const finding of report.findings) {
    console.log(`${finding.ok ? 'PASS' : 'FAIL'}  ${finding.name} — ${finding.detail}`);
  }
  console.log('\nBundle cost (layers only, project layer excluded):');
  for (const cost of report.costs) {
    const name = label(cost.stack, cost.targets).padEnd(24);
    console.log(
      `  ${name} ${String(cost.estimatedTokens).padStart(5)} tokens  ${cost.lines} lines`,
    );
  }
  if (report.commandCosts.length > 0) {
    console.log('\nSlash commands (installed per repo, loaded on demand):');
    for (const command of report.commandCosts) {
      const name = command.name.padEnd(24);
      console.log(
        `  ${name} ${String(command.estimatedTokens).padStart(5)} tokens  ${command.lines} lines`,
      );
    }
  }
  if (report.echoes.length > 0) {
    console.log(`\nRules stated in more than one layer (${report.echoes.length}):`);
    for (const echo of report.echoes) {
      console.log(`  ${echo.layers.join(' + ')}\n    ${echo.line}`);
    }
  }
  if (report.commandEchoes.length > 0) {
    console.log(`\nLines a command shares with a layer (${report.commandEchoes.length}):`);
    for (const echo of report.commandEchoes) {
      console.log(`  ${echo.layers.join(' + ')}\n    ${echo.line}`);
    }
  }
  if (report.unclaimedDenies.length > 0) {
    console.log(`\nDeny rules no instruction layer explains (${report.unclaimedDenies.length}):`);
    for (const rule of report.unclaimedDenies) {
      console.log(`  ${rule}`);
    }
  }
};

export const main = (): void => {
  const athenaDir = dirname(fileURLToPath(import.meta.url));
  const report = harnessLint(join(athenaDir, 'instructions'), join(athenaDir, 'permissions'));
  // --write regenerates the committed scorecard, so the numbers land in the PR diff rather
  // than only on the screen of whoever happened to run this.
  const written =
    process.argv.includes('--write') && report.scorecard !== null
      ? writeHarnessArtifacts(athenaDir, report.scorecard)
      : [];
  for (const path of written) {
    console.log(`wrote ${path}\n`);
  }
  // Re-measure after a write so the printed report and the exit code describe the file that
  // is now on disk, and a real failure still fails the run.
  const final = written
    ? harnessLint(join(athenaDir, 'instructions'), join(athenaDir, 'permissions'))
    : report;
  printReport(final);
  if (anyFailed(final.findings)) {
    process.exitCode = 1;
  }
};

// The CLI entry guard cannot be exercised from a test: the test runner is always
// argv[1], never this module. Excluded so the score measures testable logic.
// Stryker disable next-line all
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
