// Evaluate the workflow itself. Keep skipped, failed and cancelled jobs distinct.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Lexer, Parser, Evaluator, data } from '@actions/expressions';
import { load } from 'js-yaml';

const yaml = await readFile(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
const workflow = load(yaml);
const api = workflow.jobs['deploy-functions'];
const site = workflow.jobs['build-and-deploy'];
const serverProbe = api.steps.find(step => step.run?.includes('--server-only'));
assert.equal(workflow.on.workflow_dispatch.inputs.deploy_functions.default, false);
assert.equal(workflow.on.workflow_dispatch.inputs.deploy_functions.type, 'boolean');
assert.equal(workflow.concurrency['cancel-in-progress'], false);
assert.equal(api.needs, 'checks');
assert.deepEqual(site.needs, ['checks', 'deploy-functions']);
assert(site.steps.some(step => step.run === 'node scripts/verify-release.mjs'));
assert(api.steps.some(step => step.run === 'node scripts/check-public-gallery.mjs'));
assert(serverProbe?.if);

function condition(source, context, cancelled) {
  const expression = source.trim().replace(/^\$\{\{|\}\}$/g, '');
  const fn = {name:'cancelled', minArgs:0, maxArgs:0, call:() => new data.BooleanData(cancelled)};
  const ast = new Parser(new Lexer(expression).lex().tokens, Object.keys(context), [fn]).parse();
  const variables = JSON.parse(JSON.stringify(context), data.reviver);
  return new Evaluator(ast, variables, new Map([[fn.name, fn]])).evaluate().coerceString() === 'true';
}

let cases = 0;
for (const [event, flag, publishFunctions, publishStatic] of [
  ['push', undefined, true, true],
  ['workflow_dispatch', true, true, false],
  ['workflow_dispatch', false, false, true],
]) {
  for (const main of [true, false]) {
    for (const checks of ['success', 'failure', 'cancelled', 'skipped']) {
      for (const functions of ['success', 'failure', 'cancelled', 'skipped']) {
        const cancelled = checks === 'cancelled' || functions === 'cancelled';
        const context = {
          github: { ref: main ? 'refs/heads/main' : 'refs/heads/develop', event_name: event },
          inputs: { deploy_functions: flag },
          needs: { checks: {result: checks}, 'deploy-functions': {result: functions} },
        };
        const label = JSON.stringify(context);
        const target = main && checks === 'success';
        // The API job and its steps inherit GitHub's implicit success() gate.
        assert.equal(checks === 'success' && condition(api.if, context, cancelled), target && publishFunctions, label);
        assert.equal(condition(site.if, context, cancelled),
          target && publishStatic && functions === (publishFunctions ? 'success' : 'skipped'), label);
        assert.equal(condition(serverProbe.if, context, cancelled), publishFunctions && !publishStatic, label);
        assert.equal(condition(site.if, context, true), false, 'cancelled run ' + label);
        cases++;
      }
    }
  }
}
console.log('Checked', cases, 'workflow combinations including manual releases and unsuccessful dependencies.');
