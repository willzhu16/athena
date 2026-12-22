import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

const [slug, action = 'check', ...args] = process.argv.slice(2);
const task = `docs/changes/${slug}`;
const roleNames = [
  'orchestrator',
  'designer',
  'business-analyst',
  'implementer',
  'tester',
  'ui-tester',
  'reviewer',
  'explainer',
  'security-reviewer',
  'architecture-reviewer',
  'performance-tester',
  'adversarial-tester',
];
const isSlug = (s) => typeof s === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
const text = (s) => typeof s === 'string' && s.trim().length > 0;
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const digest = (data) => createHash('sha256').update(data).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function local(path) {
  requireThat(text(path) && !/[\\:\p{Cc}]/u.test(path), 'Use project-relative paths');
  let prefix = '';
  for (const part of path.split('/')) {
    requireThat(
      part && !/[. ]$/.test(part) && !/^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(part),
      `Unsafe path: ${path}`,
    );
    prefix = prefix ? `${prefix}/${part}` : part;
    const stat = lstatSync(prefix, { throwIfNoEntry: false });
    requireThat(
      !stat || stat.isFile() || stat.isDirectory(),
      `Unsupported link or special file: ${prefix}`,
    );
  }
  return path;
}

function contents(path) {
  const data = readFileSync(local(path));
  requireThat(data.length && /\S/.test(data.toString('utf8')), `Empty evidence: ${path}`);
  return data;
}

function json(path) {
  const value = JSON.parse(
    contents(path)
      .toString('utf8')
      .replace(/^\uFEFF/, ''),
  );
  requireThat(object(value), `Expected JSON object: ${path}`);
  return value;
}

function save(path, value, once = false) {
  const destination = local(`${task}/${path}`);
  mkdirSync(dirname(destination), { recursive: true });
  const temp = `${destination}.${randomUUID()}.tmp`;
  const bytes =
    typeof value === 'string' || Buffer.isBuffer(value)
      ? value
      : `${JSON.stringify(value, null, 2)}\n`;
  try {
    writeFileSync(temp, bytes, { flag: 'wx' });
    if (once) linkSync(temp, destination);
    else renameSync(temp, destination);
  } finally {
    rmSync(temp, { force: true });
  }
}

function checkpoint() {
  requireThat(
    args.length === 0 || (args.length === 1 && isSlug(args[0])),
    'Invalid checkpoint worker',
  );
  const note = readFileSync(0, 'utf8');
  requireThat(text(note), 'Empty checkpoint');
  save(args.length ? `progress/${args[0]}.md` : 'progress.md', note);
  console.log('Checkpoint saved');
}

function latestRevision() {
  const root = local(`${task}/approved`);
  if (!lstatSync(root, { throwIfNoEntry: false })) return;
  return readdirSync(root)
    .filter((name) => /^revision-\d{3}$/.test(name))
    .sort()
    .at(-1);
}

function validatePlan(plan) {
  requireThat(
    object(plan) && ['codex', 'claude'].includes(plan.host) && object(plan.models),
    'Missing host or model approval',
  );
  requireThat(['none', 'existing', 'new'].includes(plan.ui), 'Specify ui: none, existing or new');
  const needed = ['orchestrator', 'tester', 'implementer', 'reviewer'];
  if (plan.ui !== 'none') needed.push('ui-tester');
  if (plan.ui === 'new') needed.push('designer');
  for (const role of needed)
    requireThat(Object.hasOwn(plan.models, role), `Missing model: ${role}`);
  for (const [role, model] of Object.entries(plan.models)) {
    requireThat(
      roleNames.includes(role) && text(model) && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model),
      `Invalid role or model: ${role}`,
    );
  }
  for (const key of ['tests', 'inputs', 'verify']) {
    const list = plan[key];
    requireThat(Array.isArray(list) && list.length && list.every(text), `Missing ${key}`);
    if (key !== 'verify') for (const path of list) local(path);
  }
  local(plan.explainer);
  requireThat(
    !plan.verify.some((v) => /^--(quick|suite)(=|$)/.test(v)),
    'Need a full verification command',
  );
}

function draft(revision) {
  const files = new Map();
  for (const name of ['spec.md', 'plan.md', 'workflow.json']) {
    const data = contents(`${task}/${name}`);
    const body = new TextDecoder('utf-8', { fatal: true }).decode(data);
    requireThat(text(body) && !body.includes('\0'), `Unreadable draft: ${name}`);
    files.set(name, data);
  }
  const plan = JSON.parse(
    files
      .get('workflow.json')
      .toString()
      .replace(/^\uFEFF/, ''),
  );
  validatePlan(plan);
  requireThat(
    plan.visuals === undefined || Array.isArray(plan.visuals),
    'Specify visuals as an array',
  );
  const visuals = [...(plan.visuals ?? [])];
  if (plan.ui === 'new' || plan.design !== undefined) visuals.push(plan.design);
  for (const file of visuals) {
    local(file);
    requireThat(
      !/^(approved|approval\.md|hashes\.json|preview\.json|spec\.md|plan\.md|workflow\.json)(\/|$)/i.test(
        file,
      ),
      `Reserved visual path: ${file}`,
    );
    files.set(file, contents(`${task}/${file}`));
  }
  const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, digest(bytes)]));
  const id = digest(JSON.stringify([slug, revision, hashes])).slice(0, 16);
  return { files, plan, preview: { id, revision, hashes } };
}

function prepare() {
  const latest = latestRevision();
  const next = Number(latest?.slice(-3) ?? 0) + 1;
  requireThat(next <= 999, 'No revision numbers left');
  const revision = `revision-${String(next).padStart(3, '0')}`;
  const { files, plan, preview } = draft(revision);
  if (action === 'preview') {
    requireThat(!args.length, 'Use preview without arguments');
    const receipt = local(`${task}/preview.json`);
    const previous = latest && lstatSync(receipt, { throwIfNoEntry: false }) && json(receipt);
    const unchanged =
      previous && previous.revision === latest && same(previous.hashes, preview.hashes);
    if (unchanged) {
      approval();
      console.log('Already approved', previous.id, latest);
    } else {
      save('preview.json', preview);
      console.log('Preview', preview.id, revision, plan.host, JSON.stringify(plan.models));
    }
    for (const name of files.keys()) {
      const path = name
        .split('/')
        .map(encodeURIComponent)
        .join('/')
        .replaceAll('(', '%28')
        .replaceAll(')', '%29');
      const label = name.replaceAll('[', '\\[').replaceAll(']', '\\]');
      console.log(`[${label}](${task}/${path})`);
    }
    if (!unchanged)
      console.log(
        'Open the links and show the summary and links in chat before asking. Wait for explicit owner approval.',
      );
    return;
  }
  requireThat(
    args.length === 1 && args[0] === preview.id && same(json(`${task}/preview.json`), preview),
    'Missing or stale preview. Present the current drafts and obtain approval first',
  );
  const decision = readFileSync(0, 'utf8');
  requireThat(text(decision), 'Supply the owner decision on stdin');
  const record = `Preview: ${preview.id}\n\n${decision}`;
  const staging = `approved/.pending-${randomUUID()}`;
  try {
    for (const [name, bytes] of files) save(`${staging}/${name}`, bytes, true);
    save(`${staging}/approval.md`, record, true);
    save(`${staging}/hashes.json`, { ...preview.hashes, 'approval.md': digest(record) }, true);
    renameSync(`${task}/${staging}`, local(`${task}/approved/${revision}`));
  } finally {
    rmSync(`${task}/${staging}`, { recursive: true, force: true });
  }
  console.log('Recorded', revision, preview.id);
}

function approval() {
  const revision = latestRevision();
  requireThat(revision, 'Missing approved revision');
  const dir = `${task}/approved/${revision}/`;
  const { plan, preview } = draft(revision);
  requireThat(
    same(json(`${task}/preview.json`), preview),
    'Working drafts differ from the approved preview',
  );
  const decision = contents(`${dir}approval.md`).toString('utf8');
  const header = `Preview: ${preview.id}\n\n`;
  requireThat(
    decision.startsWith(header) && text(decision.slice(header.length)),
    'Missing decision for this preview',
  );
  const hashes = json(`${dir}hashes.json`);
  for (const [file, hash] of Object.entries({
    ...preview.hashes,
    'approval.md': digest(decision),
  })) {
    requireThat(
      hashes[file] === hash && digest(contents(dir + file)) === hash,
      `Approval drift: ${file}`,
    );
  }
  return { plan, key: digest(JSON.stringify([revision, hashes])), revision };
}

function redEvidence() {
  const record = json(`${task}/red.json`);
  requireThat(text(record.tester) && text(record.reason), 'Missing tester or failing behavior');
  return {
    tester: record.tester,
    reason: record.reason,
    report: record.report,
    hash: digest(contents(record.report)),
  };
}

function testHashes(plan) {
  return Object.fromEntries(plan.tests.map((path) => [path, digest(contents(path))]));
}

function baseline({ plan, key }) {
  const red = redEvidence();
  const tests = testHashes(plan);
  if (action === 'baseline') {
    save('baseline.json', { key, red, tests }, true);
    console.log('Frozen tests:', plan.tests.length);
    return;
  }
  const original = json(`${task}/baseline.json`);
  requireThat(
    key === original.key && same(red, original.red),
    'Stale baseline or changed red evidence',
  );
  requireThat(
    object(original.tests) &&
      same(Object.keys(original.tests), Object.keys(tests)) &&
      Object.values(original.tests).every(
        (hash) => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash),
      ),
    'Invalid baseline',
  );
  const changes = plan.tests.filter((path) => tests[path] !== original.tests[path]);
  if (changes.length) console.log('Independent test acceptance required:', changes.join(', '));
  return { tester: red.tester, changes, tests, original };
}

function state({ plan, key }, tests) {
  const files = new Map();
  function visit(path) {
    if (lstatSync(local(path)).isFile()) {
      files.set(path, digest(readFileSync(path)));
      return;
    }
    for (const entry of readdirSync(path)) visit(`${path}/${entry}`);
  }
  for (const path of plan.inputs) visit(path);
  requireThat(files.size, 'No verification inputs');
  const explainer = digest(contents(plan.explainer));
  return digest(
    JSON.stringify([
      key,
      tests,
      explainer,
      [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ]),
  );
}

function verify(approved, tests) {
  const argv = args.slice(1);
  requireThat(
    args[0] === '--' && same(argv, approved.plan.verify),
    'Supply the exact approved full command after --',
  );
  const runId = randomUUID();
  const log = `.artemis/runs/delivery-${runId}.log`;
  const record = { runId, log, status: 'running' };
  save('verified.json', record);
  const before = state(approved, tests);
  mkdirSync(dirname(local(log)), { recursive: true });
  const fd = openSync(log, 'wx');
  let result;
  try {
    result = spawnSync(argv[0], argv.slice(1), { stdio: ['ignore', fd, fd], windowsHide: true });
  } finally {
    closeSync(fd);
  }
  requireThat(
    json(`${task}/verified.json`).runId === runId,
    'Overlapping runs. Serialize verification',
  );
  const output = readFileSync(log);
  const partial = /^(?:PARTIAL|NOT RUN)\b/im.test(output.toString('utf8'));
  if (result.error || result.status !== 0 || partial) {
    save('verified.json', { ...record, status: 'failed' });
    console.error(output.subarray(-1600).toString('utf8'));
    throw new Error(`Failed or incomplete verification: ${result.error?.message ?? log}`);
  }
  const current = approval();
  const after = state(current, baseline(current));
  requireThat(before === after, 'Inputs changed during verification. Rerun');
  save('verified.json', { ...record, status: 'passed', state: after, logHash: digest(output) });
  console.log('Full verification passed:', runId, log);
}

function check(approved, tests) {
  const run = json(`${task}/verified.json`);
  requireThat(
    text(run.runId) &&
      run.status === 'passed' &&
      run.state === state(approved, tests) &&
      run.logHash === digest(readFileSync(local(run.log))),
    'Full verification missing, interrupted or stale',
  );
  const review = json(`${task}/review.json`);
  requireThat(
    review.runId === run.runId && review.verdict === 'approved',
    'Fresh approval of this run required',
  );
  const identities = [review.implementer, review.reviewer, tests.tester];
  const evidence = [review.evidence];
  if (approved.plan.ui !== 'none') {
    evidence.push(review.browser, review.visual);
    if (review.uiTester !== tests.tester) identities.push(review.uiTester);
  }
  if (approved.plan.ui === 'new') {
    identities.push(review.designer);
    evidence.push(review.designSignoff);
  }
  requireThat(
    identities.every(text) &&
      new Set(identities.map((id) => id.trim().toLowerCase())).size === identities.length,
    'Missing or overlapping worker identities',
  );
  for (const path of evidence) {
    requireThat(
      object(review.hashes) &&
        text(review.hashes[path]) &&
        review.hashes[path].toLowerCase() === digest(contents(path)),
      `Missing or changed review evidence: ${path}`,
    );
  }
  for (const path of tests.changes) {
    requireThat(
      object(review.testChanges) && text(review.testChanges[path]),
      `Missing reviewer acceptance: ${path}`,
    );
  }
  console.log('READY FOR OWNER REVIEW', approved.revision, run.runId);
}

function main() {
  requireThat(
    isSlug(slug),
    'Use <slug> [preview|approve|plan|model|baseline|verify|check|checkpoint]',
  );
  if (action === 'preview' || action === 'approve') return prepare();
  if (action === 'checkpoint') return checkpoint();
  if (action === 'model') {
    const { plan, revision } = approval();
    const [host, role, model] = args;
    requireThat(
      args.length === 3 &&
        host === plan.host &&
        Object.hasOwn(plan.models, role) &&
        plan.models[role] === model,
      'Assignment differs from the approved host, role or model',
    );
    console.log('Approved assignment:', revision, host, role, model);
    return;
  }
  requireThat(
    ['plan', 'baseline', 'verify', 'check'].includes(action) &&
      (action === 'verify' || !args.length),
    'Invalid action or arguments',
  );
  const approved = approval();
  if (action === 'plan') {
    console.log(approved.revision, approved.plan.host, JSON.stringify(approved.plan.models));
    return;
  }
  const tests = baseline(approved);
  if (action === 'baseline') return;
  if (action === 'verify') return verify(approved, tests);
  check(approved, tests);
}

try {
  main();
} catch (error) {
  console.error('BLOCKED:', error.message);
  process.exitCode = 1;
}
