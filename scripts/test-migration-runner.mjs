import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const migrations = [
  ['004_admin_stabilization', []],
  ['005_admin_workspace', ['--workspace']],
  ['006_gallery_moderation', ['--gallery']],
  ['007_editor_versions', ['--editor']],
];

// Called on the freshly reset SEO fixture. Run the exact bundled CLI that the
// workflow deploys. Keep intentionally broken copies out of the build output.
export async function rehearseMigrations(db) {
  const {PG_HOST, PG_DATABASE, PG_PORT, PG_USER, PG_PASSWORD} = process.env;
  assert(['localhost','127.0.0.1','::1'].includes(PG_HOST) && PG_DATABASE === 'quizflow_seo_test');
  assert.equal((await db.query('SELECT current_database() AS db')).rows[0].db, PG_DATABASE);
  const dir = await mkdtemp(join(tmpdir(), 'potok-migrations-'));
  const env = {PG_HOST, PG_DATABASE, PG_PORT, PG_USER, PG_PASSWORD, PG_DISABLE_SSL: 'true'};
  const run = async (...flags) => {
    const {stdout} = await exec(process.execPath, [join(dir, 'index.cjs'), ...flags], {env, timeout: 30000});
    return JSON.parse(stdout.trim().split('\n').at(-1));
  };
  const empty = async () => {
    const {rows} = await db.query("SELECT to_regclass('public.schema_migrations') AS history, to_regclass('public.quiz_display_code_seq') AS seq");
    assert.deepEqual(rows, [{history: null, seq: null}]);
  };
  try {
    await cp(new URL('../yc-functions/dist/admin-migration/', import.meta.url), dir, {recursive: true});
    assert.equal((await run()).event, 'admin_schema_preflight');
    await empty();
    const first = join(dir, migrations[0][0] + '.sql');
    const sql = await readFile(first, 'utf8');
    assert.match(sql, /COMMIT;\s*$/);
    await writeFile(first, sql.replace(/COMMIT;\s*$/, 'SELECT 1/0;\nCOMMIT;\n'));
    await assert.rejects(run('--apply'), error => error.code === 1 && error.stderr.includes('22012'));
    await empty();
    await writeFile(first, sql);

    const history = [];
    for (const [version, flags] of migrations) {
      const body = await readFile(join(dir, version + '.sql'));
      const source = await readFile(new URL('../yc-functions/migrations/' + version + '.sql', import.meta.url));
      assert(body.equals(source), 'SQL bundle mismatch for ' + version);
      const checksum = createHash('sha256').update(body).digest('hex');
      history.push({version,checksum});
      const results = await Promise.all([run('--apply',...flags), run('--apply',...flags)]);
      assert.deepEqual(results.map(r=>r.status).sort(), ['already_applied','applied']);
      assert.equal(results.find(r=>r.status==='applied').checksum, checksum);
    }
    await writeFile(first, sql + '\n-- different content\n');
    await assert.rejects(run('--apply'), error => error.code === 1 && error.stderr.includes('admin_migration_failed'));
    const receipts = await db.query('SELECT version,checksum FROM public.schema_migrations ORDER BY version');
    assert.deepEqual(receipts.rows, history);
    console.log('Verified 004–007, dry run, rollback, concurrent repeat, checksums and refusal of modified SQL');
  } finally {
    await rm(dir, {recursive:true, force:true});
  }
}
