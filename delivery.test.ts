import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('./skills/artemis-workflow/delivery.mjs', import.meta.url));
const slug = 'show-total';
const change = `docs/changes/${slug}`;
const approved = `${change}/approved/revision-001`;
const test = 'tests/behavior.js';
const models = {
  orchestrator: 'inherit',
  tester: 'inherit',
  implementer: 'inherit',
  reviewer: 'inherit',
};
const newDesign = {
  ui: 'new',
  design: 'mock.html',
  models: { ...models, 'ui-tester': 'inherit', designer: 'inherit' },
};
const ui = { uiTester: 'agent-d', browser: 'browser.log', visual: 'visual.md' };
const signoff = { ...ui, designer: 'agent-e', designSignoff: 'designer.md' };
const ready = 'READY FOR OWNER REVIEW';
const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Exercise the portable CLI as a consumer, including its real child process and files.
const project = (options: Record<string, unknown> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-delivery-'));
  temporary.push(dir);
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const read = (path: string) => readFileSync(join(dir, path), 'utf8');
  const snapshot = {
    'spec.md': 'Show the sum of the item prices.',
    'plan.md': 'Test the total before implementing it.',
    'approval.md': 'Test fixture. The project maintainer approved the plan and model assignments.',
    'workflow.json': JSON.stringify({
      host: 'codex',
      models,
      ui: 'none',
      tests: [test],
      inputs: ['src', 'tests', 'verify.mjs'],
      verify: ['node', 'verify.mjs'],
      explainer: 'HOW-IT-WORKS.html',
      ...options,
    }),
    ...(options.ui === 'new' ? { 'mock.html': '<output>Total</output>' } : {}),
  };
  const hashes: Record<string, string> = {};
  for (const [path, text] of Object.entries(snapshot)) {
    put(`${approved}/${path}`, text);
    hashes[path] = createHash('sha256').update(text).digest('hex');
  }
  put(`${approved}/hashes.json`, JSON.stringify(hashes));
  put(`${change}/spec.md`, snapshot['spec.md']);
  put(`${change}/plan.md`, snapshot['plan.md']);
  put(test, 'assert.equal(total(1, 2), 3);');
  put('src/total.js', 'const total = (a, b) => a + b;');
  put('red.log', 'AssertionError: expected 3 but received 0');
  put(
    `${change}/red.json`,
    JSON.stringify({ tester: 'agent-a', reason: 'Expected sum was missing', report: 'red.log' }),
  );
  put('review.md', 'Checked the sum against the approved examples.');
  put('HOW-IT-WORKS.html', '<p>The total adds the item prices.</p>');
  put(
    'verify.mjs',
    `import { existsSync, writeFileSync } from 'node:fs';
     writeFileSync('ran.txt', 'ran');
     if (existsSync('fail')) process.exitCode = 1;`,
  );
  const run = (args: string[], input: string) => {
    const result = spawnSync('node', [cli, slug, ...args], { cwd: dir, input, encoding: 'utf8' });
    if (result.error) throw result.error;
    expect(result.signal).toBeNull();
    return result;
  };
  const ok = (args: string[], input = '') => {
    const result = run(args, input);
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  };
  const blocked = (args: string[] = ['check'], input = '') => {
    const result = run(args, input);
    expect(result.status, result.stdout).toBeGreaterThan(0);
    expect(result.stdout).not.toContain(ready);
  };
  const verify = () => {
    ok(['verify', '--', 'node', 'verify.mjs']);
    expect(existsSync(join(dir, 'ran.txt'))).toBe(true);
    const { runId } = JSON.parse(read(`${change}/verified.json`));
    expect(runId).toMatch(/\S/);
    return runId;
  };
  const review = (runId: string, extra: Record<string, unknown> = {}) => {
    const hashes: Record<string, string> = {};
    const paths = [extra.evidence ?? 'review.md', extra.browser, extra.visual, extra.designSignoff];
    for (const path of paths) {
      if (typeof path === 'string' && existsSync(join(dir, path))) {
        hashes[path] = createHash('sha256')
          .update(readFileSync(join(dir, path)))
          .digest('hex');
      }
    }
    put(
      `${change}/review.json`,
      JSON.stringify({
        runId,
        implementer: 'agent-b',
        reviewer: 'agent-c',
        verdict: 'approved',
        evidence: 'review.md',
        hashes,
        ...extra,
      }),
    );
  };
  return { dir, put, read, ok, blocked, verify, review };
};

describe('delivery readiness', () => {
  it('AC-405: shows the approved roster and validates the latest revision and working copy', () => {
    const { ok, blocked, put, dir } = project();
    const roster = ok(['plan']);
    for (const role of Object.keys(models)) expect(roster).toContain(role);
    expect(roster).toContain('inherit');
    const latest = `${change}/approved/revision-002`;
    cpSync(join(dir, approved), join(dir, latest), { recursive: true });
    put(`${approved}/spec.md`, 'obsolete');
    ok(['plan']);
    put(`${latest}/approval.md`, 'edited after approval');
    blocked(['plan']);
  });

  it.each([{ tester: undefined }, { reviewer: 4 }, { stranger: 'inherit' }])(
    'AC-405: rejects a missing, malformed or unknown role in %j',
    (override) => {
      project({ models: { ...models, ...override } }).blocked(['plan']);
    },
  );

  it('AC-405: rejects a singleton array in place of an approved hash', () => {
    const { ok, blocked, read, put } = project();
    const path = `${approved}/hashes.json`;
    const hashes = JSON.parse(read(path));
    ok(['plan']);
    hashes['approval.md'] = [hashes['approval.md']];
    put(path, JSON.stringify(hashes));
    blocked(['plan']);
  });

  it('AC-405: checks the exact host, role and approved model before dispatch', () => {
    const { ok, blocked } = project({
      models: { ...models, 'security-reviewer': 'specialist-v2' },
    });
    ok(['model', 'codex', 'security-reviewer', 'specialist-v2']);
    ok(['model', 'codex', 'tester', 'inherit']);
    blocked(['model', 'claude', 'security-reviewer', 'specialist-v2']);
    blocked(['model', 'codex', 'architecture-reviewer', 'specialist-v2']);
    blocked(['model', 'codex', 'security-reviewer', 'inherit']);
    blocked(['model', 'codex', 'tester', 'specialist-v2']);
    blocked(['model', 'codex', 'tester']);
    blocked(['model', 'codex']);
    blocked(['model']);
  });

  it('AC-406: freezes the red report and prevents replacing the test baseline', () => {
    const { ok, blocked, put, read, verify, review } = project();
    const red = read('red.log');
    put('red.log', ' ');
    blocked(['baseline']);
    put('red.log', red);
    ok(['baseline']);
    const baseline = read(`${change}/baseline.json`);
    review(verify());
    put('red.log', 'different failure');
    blocked();
    put('red.log', red);
    put(test, 'assert(true);');
    blocked(['baseline']);
    expect(read(`${change}/baseline.json`)).toBe(baseline);
  });

  it('AC-406: requires a fresh independent explanation for each changed test', () => {
    const { ok, blocked, put, verify, review } = project();
    ok(['baseline']);
    put(test, 'assert.equal(total(2, 3), 5);');
    const run = verify();
    review(run);
    blocked();
    review(run, { testChanges: { [test]: ' ' } });
    blocked();
    review(run, { testChanges: { [test]: 'New prices check the same rule.' } });
    expect(ok(['check'])).toContain(ready);
    put(test, 'assert(true);');
    blocked();
  });

  it('AC-407: runs only an explicit exact command and needs fresh review even on a rerun', () => {
    const { dir, ok, blocked, verify, review } = project();
    ok(['baseline']);
    blocked(['verify']);
    blocked(['verify', '--', 'node', 'verify.mjs', 'extra']);
    expect(existsSync(join(dir, 'ran.txt'))).toBe(false);
    const first = verify();
    blocked();
    review(first);
    expect(ok([])).toContain(ready);
    const second = verify();
    expect(second).not.toBe(first);
    blocked();
    review(second);
    expect(ok(['check'])).toContain(ready);
  });

  it('AC-407: a failed rerun invalidates the prior success even with identical inputs', () => {
    const { ok, blocked, put, verify, review } = project();
    ok(['baseline']);
    review(verify());
    expect(ok(['check'])).toContain(ready);
    put('fail', 'simulate an unavailable service');
    blocked(['verify', '--', 'node', 'verify.mjs']);
    blocked();
  });

  it('AC-407: blocks changed working documents, changed files and additions under inputs', () => {
    const { ok, blocked, put, read, verify, review } = project();
    ok(['baseline']);
    review(verify());
    expect(ok(['check'])).toContain(ready);
    for (const path of [`${change}/plan.md`, `${change}/spec.md`, 'src/total.js']) {
      const original = read(path);
      put(path, 'changed');
      blocked();
      put(path, original);
    }
    put('src/sub/new.js', 'new behavior');
    blocked();
  });

  it('AC-408: blocks self-review, self-authored tests and missing delivery evidence', () => {
    const { ok, blocked, put, verify, review } = project();
    ok(['baseline']);
    const run = verify();
    for (const extra of [
      { reviewer: 'agent-b' },
      { implementer: 'agent-a' },
      { verdict: 'rejected' },
      { evidence: 'missing.md' },
    ]) {
      review(run, extra);
      blocked();
    }
    review(run);
    expect(ok(['check'])).toContain(ready);
    put('HOW-IT-WORKS.html', '');
    blocked();
  });

  it('AC-408: requires browser, visual and designer evidence against the approved mockup', () => {
    const { ok, blocked, put, read, verify, review } = project(newDesign);
    ok(['baseline']);
    const run = verify();
    put('browser.log', 'The cart reflects both prices.');
    put('visual.md', 'The total remains visible at mobile widths.');
    review(run, ui);
    blocked();
    review(run, signoff);
    blocked();
    put('designer.md', 'Matches the selected layout.');
    review(run, signoff);
    expect(ok(['check'])).toContain(ready);
    for (const path of [ui.browser, ui.visual]) {
      const original = read(path);
      put(path, '');
      blocked();
      put(path, original);
    }
    put(`${approved}/mock.html`, 'different design');
    blocked();
  });

  it('AC-408: rejects a review missing its evidence hashes', () => {
    const { ok, blocked, verify, review } = project();
    ok(['baseline']);
    const run = verify();
    review(run);
    expect(ok(['check'])).toContain(ready);
    review(run, { hashes: undefined });
    blocked();
  });

  it.each(['review.md', ui.browser, ui.visual, signoff.designSignoff])(
    'AC-408: blocks nonempty replacement of %s after signoff',
    (path) => {
      const { ok, blocked, put, verify, review } = project(newDesign);
      ok(['baseline']);
      put(ui.browser, 'Cart totals passed in the browser.');
      put(ui.visual, 'The mobile layout matches.');
      put(signoff.designSignoff, 'Approved the final design.');
      review(verify(), signoff);
      expect(ok(['check'])).toContain(ready);
      put(path, 'Replacement after signoff.');
      blocked();
    },
  );

  it('AC-409: keeps checkpoints separate, replaces files and preserves the last good save', () => {
    const { dir, ok, blocked, read } = project();
    const worker = ['checkpoint', 'add-prices'];
    const path = `${change}/progress/add-prices.md`;
    ok(['checkpoint'], 'Main thread\n');
    ok(worker, 'Testing\n');
    expect(read(path)).toBe('Testing\n');
    // An in-place write would also corrupt another link to the old checkpoint.
    linkSync(join(dir, path), join(dir, 'previous.md'));
    ok(worker, 'Verified\n');
    expect(read('previous.md')).toBe('Testing\n');
    blocked(worker);
    blocked(['checkpoint', '../progress'], 'overwrite main thread');
    expect(read(path)).toBe('Verified\n');
    expect(read(`${change}/progress.md`)).toBe('Main thread\n');
  });
});
