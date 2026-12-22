// Exercise the actual shell and PowerShell entry points in a private fixture.
// The only command implementations on the test PATH for aws/yc/npm are stubs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { load } from 'js-yaml';
import { plan } from '../deploy/static-files.mjs';

const dir = await mkdtemp(join(tmpdir(), 'potok-release-'));
const log = join(dir, 'commands.jsonl');
const bin = join(dir, 'bin');
const env = {
  PATH: bin + delimiter + process.env.PATH, HOME: dir, LOG: log,
  YC_FOLDER_ID:'folder', YC_BUCKET: 'fixture', YC_S3_ENDPOINT: 'http://127.0.0.1:1',
  AWS_ACCESS_KEY_ID:'stub', AWS_SECRET_ACCESS_KEY:'stub', YC_CDN_RESOURCE_ID:'fixture',
  GITHUB_STEP_SUMMARY: join(dir, 'versions.txt'),
};
const stub = `#!/usr/bin/env node
const fs = require('node:fs');
const name = require('node:path').basename(process.argv[1]);
const args = process.argv.slice(2);
const option = key => args[args.indexOf(key)+1];
const mode = process.env.MODE;
fs.appendFileSync(process.env.LOG, JSON.stringify([name,...args])+'\\n');
if (name==='npm') process.exit(0);
if (name==='aws') process.exit(mode==='upload-failure' && args.some(a => a.endsWith('legal/legal.css')) ? 1 : 0);
const route = args.slice(0,3).join(' ');
const out = value => console.log(JSON.stringify(value));
const seo = {name:'potok-public-quiz-seo',id:'seo'};
const cron = {name:'potok-cron-cleanup',id:'cron'};
if (route==='cdn cache purge') process.exit(mode==='purge-failure'?1:0);
else if (route==='lockbox secret list') out([{name:'potok-secrets',id:'lockbox'}]);
else if (route==='iam service-account list') out([{name:'quizflow-functions',id:'invoker'}]);
else if (route==='serverless function get') out({id:'router-id'});
else if (route==='lockbox payload get') {
  const fields = ['PG_HOST','PG_PORT','PG_DATABASE','PG_USER','PG_PASSWORD','PG_CA_CERT',
    'OTP_PEPPER','SESSION_PEPPER','MFA_ENCRYPTION_KEY','FRONTEND_URL','ALLOWED_ORIGINS',
    'YANDEX_OAUTH_CLIENT_ID','YANDEX_OAUTH_CLIENT_SECRET','POSTBOX_SMTP_USER','POSTBOX_SMTP_PASSWORD',
    'POSTBOX_FROM_EMAIL','OPENROUTER_API_KEY','UNRELATED'];
  if(mode==='missing') fields.splice(4,1);
  if(mode==='no-ca') fields.splice(fields.indexOf('PG_CA_CERT'),1);
  if(mode==='no-oauth') fields.splice(fields.indexOf('YANDEX_OAUTH_CLIENT_ID'),1);
  if(mode==='half-billing') fields.push('YOOKASSA_SHOP_ID');
  if(mode==='half-storage') fields.push('YC_SECRET_ACCESS_KEY');
  if(mode==='legacy-ai') fields.splice(fields.indexOf('OPENROUTER_API_KEY'),1,'OPEN_ROUTES_API_KEY','OPENROUTER_API_URL');
  if(mode==='aliased') fields.splice(fields.indexOf('PG_HOST'),1,'database-host');
  if(mode==='billing') fields.push('YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY');
  if(mode==='malformed') { console.log('{"bad":"fixture-value"');process.exit(0); }
  if(mode==='ambiguous') fields.push('PG_USER');
  if(mode==='api-failure') { console.error('fixture-value');process.exit(1); }
  out({version_id:mode==='no-version' ? '' : mode==='wrong-version'?'other':'pinned',entries:fields.map(key=>({key,
    text_value:mode==='empty' && key==='POSTBOX_FROM_EMAIL'?'   ':'fixture-value-'+key}))});
}
else if (route==='serverless function list') out(mode==='first'?[]:[seo,cron]);
else if (route==='serverless function create') out({id:'created',name:option('--name')});
else if (route==='serverless function invoke') out({statusCode:mode==='invoke-failure'?500:200,body:JSON.stringify({ok:true})});
else if (route==='serverless function version') {
  if (args[3]==='get-by-tag') {
    const fn = option('--function-name');
    if(option('--tag')!=='$latest') process.exit(1);
    const keys = ['PG_HOST','PG_DATABASE','PG_USER','PG_PORT','PG_PASSWORD','PG_CA_CERT','OTHER'];
    if(mode==='omit-port') keys.splice(keys.indexOf('PG_PORT'),1);
    if(mode==='drop-optional') keys.push('S3_BUCKET');
    if(mode==='legacy-ai') keys.push('OPENROUTER_API_KEY');
    if(mode==='billing') keys.push('YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY');
    if(mode==='no-ca') keys.splice(keys.indexOf('PG_CA_CERT'),1);
    if(mode==='empty-id') keys.push('PG_PORT');
    if(mode==='missing') keys.splice(4,1);
    if(mode==='ambiguous') keys.push('PG_USER');
    out({id:fn+'-previous',service_account_id:fn+'-account',connectivity:{network_id:fn+'-net'},
      environment:mode==='plain' ? {AI_PROXY_TITLE:'fixture-value'} : {},
      secrets:keys.map(key=>({key:mode==='aliased' && key==='PG_HOST'?'database-host':key,environment_variable:key,
        id:mode==='wrong-secret'?'different':'lockbox',version_id:mode==='unversioned'?undefined:'pinned'}))});
  } else if (args[3]==='create') {
    if (!fs.existsSync(option('--source-path')) || mode==='version-failure') process.exit(1);
    out({id:args.includes('--function-id') ? option('--function-id')+'-new' : 'router-new'});
  } else process.exit(1);
} else if (route==='serverless api-gateway list') {
  if (mode==='gateway-list-failed') process.exit(1);
  out(mode==='first'?[]:[seo,{name:'potok-api'}]);
}
else if (route==='serverless api-gateway create'||route==='serverless api-gateway update') {
  if (option('--name')==='potok-api') fs.copyFileSync(option('--spec'),'gateway-test.yaml');
  out({domain:'preview.invalid'});
}
else process.exit(1);
`;
async function run(command, args, mode = 'existing', shouldPass = true) {
  await writeFile(log, '');
  const result = spawnSync(command, args, {
    cwd:dir, env:{...env, MODE:mode}, encoding:'utf8', timeout:90000,
  });
  if (result.error) throw result.error;
  assert(![result.stdout,result.stderr,await readFile(log,'utf8')].some(text=>text.includes('fixture-value')),
    'Lockbox data printed or passed as a CLI argument');
  assert.equal(result.status === 0, shouldPass, mode + ' ' + result.stdout + result.stderr);
  return (await readFile(log,'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
}

try {
  await mkdir(bin);
  for (const name of ['yc','aws','npm']) await writeFile(join(bin,name), stub, {mode:0o755});
  for (const file of ['deploy/deploy.sh','deploy/deploy.ps1','deploy/static-files.mjs','deploy/deploy-public-quiz-seo.ps1',
    'deploy/api-release.mjs','deploy/yc-functions.ps1','deploy/apply-auth-migration.ps1',
    'yc-functions/deploy/cloud-config.cjs','yc-functions/deploy/deploy.ps1','yc-functions/deploy/deploy-all.ps1',
    'yc-functions/deploy/deploy-functions.sh','yc-functions/deploy/deploy-gateway.sh',
    'yc-functions/deploy/gateway-spec.yaml','yc-functions/dist/api-router',
    'public','deploy/yandex-cloud','dist','yc-functions/dist/public-quiz-seo','yc-functions/dist/cron-cleanup']) {
    await cp(new URL('../' + file,import.meta.url), join(dir,file), {recursive:true});
  }
  const versions = calls => calls.filter(c=>c[3]==='version' && c[4]==='create');
  const api = ['yc-functions/deploy/deploy-functions.sh','--migrate'];
  const gateway = ['yc-functions/deploy/deploy-gateway.sh'];
  const migrations = join(dir,'yc-functions/dist/admin-migration');
  await mkdir(migrations);
  for (const file of ['004_admin_stabilization','005_admin_workspace','006_gallery_moderation','007_editor_versions']) {
    await cp(new URL('../yc-functions/dist/admin-migration/' + file + '.sql', import.meta.url), join(migrations,file+'.sql'));
  }
  await writeFile(join(migrations,'index.cjs'),`
    const env = process.env;
    if (env.PG_PASSWORD !== 'fixture-value-PG_PASSWORD' || env.PG_DISABLE_SSL !== 'false' ||
        env.OPENROUTER_API_KEY || !process.argv.includes('--apply')) process.exit(1);
    require('node:fs').appendFileSync(env.LOG,JSON.stringify(['migration', ...process.argv.slice(2)])+'\\n');
    if (env.MODE==='migration-failure') process.exit(1);
  `);
  const readActive = [join(dir, 'read-active.cjs')];
  await writeFile(readActive[0], `
    const {activeEnvironment} = require('./yc-functions/deploy/cloud-config.cjs');
    const {env,version} = activeEnvironment(process.env.MODE==='billing');
    if (!version.endsWith('-previous') || env.PG_DISABLE_SSL!=='false' || env.PG_PASSWORD!=='fixture-value-PG_PASSWORD' ||
      env.OPENROUTER_API_KEY || env.OTHER || env.UNRELATED) process.exit(1);
    if (process.env.MODE==='aliased' && env.PG_HOST!=='fixture-value-database-host') process.exit(1);
    if (process.env.MODE==='omit-port' && env.PG_PORT!=='6432') process.exit(1);
    if (process.env.MODE==='billing' && env.YOOKASSA_SECRET_KEY!=='fixture-value-YOOKASSA_SECRET_KEY') process.exit(1);
  `);
  for (const mode of ['existing','unversioned','aliased','billing','omit-port']) {
    const calls = await run(process.execPath, readActive, mode);
    assert.equal(calls[0][4], 'get-by-tag');
    assert(calls[0].includes('$latest'));
    assert.equal(calls.filter(c=>c.includes('payload')).length,1);
    assert.equal(calls[1].includes('--version-id'), mode!=='unversioned');
    assert(calls.every(call=>call.includes('--folder-id')&&call.includes('folder')));
  }
  for (const mode of ['missing','ambiguous','no-ca','wrong-version','api-failure','malformed']) {
    await run(process.execPath, readActive, mode, false);
  }
  console.log('Verified active configuration, pinned and unpinned versions, aliases, isolation and redaction');
  const deployed = await run('bash',api);
  const [router] = versions(deployed);
  assert.equal(versions(deployed).length,1);
  assert.equal(router,deployed.at(-1));
  assert(router.includes('potok-api-quizzes') && router.includes('index.handler'));
  assert(router.includes('potok-api-quizzes-account') && router.includes('potok-api-quizzes-net'));
  assert.deepEqual(deployed.filter(c=>c[0]==='migration').map(c=>c.slice(1)),[
    ['--apply'],['--apply','--workspace'],['--apply','--gallery'],['--apply','--editor'],
  ]);
  const bindings = router.filter(arg=>arg.startsWith('environment-variable='));
  assert.equal(bindings.length,17);
  assert(bindings.every(arg=>arg.includes(',version-id=pinned,') && !arg.includes('UNRELATED')));
  assert(!(await readFile(env.GITHUB_STEP_SUMMARY,'utf8')).includes('fixture-value'));
  for (const mode of ['missing','empty','ambiguous','no-version','api-failure','migration-failure','version-failure',
    'drop-optional','plain','no-ca','no-oauth','wrong-secret','half-billing','half-storage','malformed']) {
    const failed = await run('bash',api,mode,false);
    if (mode!=='version-failure') assert.equal(versions(failed).length,0);
    if (!['migration-failure','version-failure'].includes(mode)) assert(!failed.some(c=>c[0]==='migration'));
  }
  for (const [mode,fragment] of [['aliased',',key=database-host'],['legacy-ai',',key=OPEN_ROUTES_API_KEY'],
    ['legacy-ai',',key=OPENROUTER_API_URL'],['unversioned',',version-id=pinned,']]) {
    const [version] = versions(await run('bash',api,mode));
    assert(version.some(flag=>flag.includes(fragment)), mode);
  }
  const manual = await run('bash',api.slice(0,1));
  assert(!manual.some(c=>c[0]==='migration'));
  const ps = ['-NoProfile','-NonInteractive','-File'];
  const old = [...ps, 'yc-functions/deploy/deploy.ps1','-FunctionName'];
  const all = [...ps,'yc-functions/deploy/deploy-all.ps1','-Migrate',
    '-ServiceAccountId','potok-api-quizzes-account','-LockboxSecretId','lockbox'];
  const combined = await run('pwsh',all);
  assert.equal(versions(combined).length,2);
  assert(versions(combined)[0].includes('potok-api-quizzes') && versions(combined)[1].includes('cron'));
  assert.equal(combined.filter(c=>c[0]==='migration').length,4);
  assert(!combined.some(c=>c.includes('api-gateway')));
  for (const args of [['api-quizzes'],['cron-cleanup','-CloudFunctionName','potok-api-quizzes'],
    ['api-router','-ServiceAccountId','other'],['api-router','-LockboxSecretId','other']]) {
    assert.equal(versions(await run('pwsh',[...old,...args],'existing',false)).length,0);
  }
  const auth = [...ps,'deploy/apply-auth-migration.ps1','-Yc',join(bin,'yc')];
  const authBuild = join(dir,'yc-functions/dist/migrate-auth-schema');
  await mkdir(authBuild);
  await writeFile(join(authBuild,'index.js'),'// isolated stub');
  for (const mode of ['existing','unversioned','aliased']) {
    const calls = await run('pwsh',auth,mode);
    const [version] = versions(calls);
    assert(version.includes('potok-auth-migration') && version.includes('potok-api-quizzes-net'));
    assert.equal(version.filter(a=>a==='--secret').length,6);
    assert.equal(version.some(a=>a.includes('version-id=')),mode!=='unversioned');
    assert(calls.at(-1).includes('invoke'));
  }
  for (const mode of ['missing','ambiguous','no-ca','version-failure']) {
    assert(!(await run('pwsh',auth,mode,false)).some(c=>c.includes('invoke')));
  }
  await run('pwsh',auth,'invoke-failure',false);
  assert.equal(versions(await run('pwsh',[...auth,'-FunctionName','potok-api-quizzes'],'existing',false)).length,0);
  console.log('Verified PowerShell router, cron, isolated auth migration and wrong-target protection');
  await rm(join(migrations,'007_editor_versions.sql'));
  assert(!(await run('bash',api,'missing-sql',false)).some(c=>c[0]==='migration'));
  await rm(join(dir,'yc-functions/dist/api-router/index.js'));
  assert(!(await run('bash',api,'no-archive',false)).some(c=>c[0]==='migration'));
  for (const [mode,expected] of [['first','create'],['existing','update']]) {
    assert.equal((await run('bash',gateway,mode)).at(-1)[3],expected);
    const spec = load(await readFile(join(dir,'gateway-test.yaml'),'utf8'));
    const cors = spec['x-yc-apigateway'].cors;
    assert.equal(cors.credentials,true);
    assert(cors.origin.includes('https://mykviz.ru') && !cors.origin.includes('*'));
    assert(cors.methods.includes('PATCH') && cors.allowedHeaders.includes('content-type'));
    const handler = spec.paths['/api/{proxy+}']['x-yc-apigateway-any-method']['x-yc-apigateway-integration'];
    assert.equal(handler.function_id,'router-id');
    assert.equal(handler.service_account_id,'invoker');
  }
  const failed = await run('bash',gateway,'gateway-list-failed',false);
  assert(!failed.some(c=>c.includes('create')||c.includes('update')));
  console.log('Verified API, pinned secrets, four migrations, gateway CORS and failure handling');

  const files = await plan();
  const uploads = calls => calls.filter(c=>c[0]==='aws' && c.includes('cp'));
  for (const [command, args] of [['bash',['deploy/deploy.sh']],['pwsh',[...ps,'deploy/deploy.ps1']]]) {
    const calls = await run(command,args);
    const sent = uploads(calls);
    assert.equal(sent.length,files.length);
    const order = sent.map(c => {
      const file = files.find(f => c.includes('s3://fixture/' + f.path));
      assert(file, 'Unknown object in ' + JSON.stringify(c));
      assert.equal(c[c.indexOf('--cache-control')+1], file.cache, file.path);
      return file.order;
    });
    assert.deepEqual(order,[...order].sort());
    assert.equal(new Set(sent.map(c=>c.find(v=>v.startsWith('s3://')))).size,files.length);
    assert(sent.at(-1).includes('s3://fixture/index.html'));
    assert(calls.at(-1).includes('purge'));
    assert(!calls.some(call=>call.includes('--delete')));
    const failed = await run(command,args,'upload-failure',false);
    assert(!uploads(failed).some(call=>call.includes('s3://fixture/index.html')));
    const purge = await run(command,args,'purge-failure',false);
    assert(purge.at(-1).includes('purge'));
    console.log(command, 'verified', files.length, 'objects, cache headers, order, failure before index and failed purge');
  }

  const publish = [...ps,'deploy/deploy-public-quiz-seo.ps1','-Yc',join(bin,'yc'),'-IncludeCleanup'];
  const calls = await run('pwsh', publish);
  assert.equal(versions(calls).length,2);
  for (const [name, id] of [['potok-public-quiz-seo','seo'],['potok-cron-cleanup','cron']]) {
    const version = versions(calls).find(c=>c.includes(id));
    assert(version.includes(name+'-net') && version.includes(name+'-account'));
    assert.equal(version.filter(v=>v==='--secret').length,6);
    assert(version.filter(v=>v.startsWith('environment-variable=')).every(v=>v.startsWith('environment-variable=PG_') && v.endsWith('version-id=pinned')));
    const record = await readFile(env.GITHUB_STEP_SUMMARY,'utf8');
    assert(record.includes(name+'-previous') && record.includes(id+'-new'));
  }
  assert(calls.at(-1).includes('update'));
  const spec = await readFile(join(dir,'yc-functions/dist/public-seo-gateway.yaml'),'utf8');
  assert.equal(spec.match(/function_id: seo/g)?.length,3);
  assert(!spec.includes('/api/'));
  const first = await run('pwsh',publish,'first');
  assert.equal(versions(first).length,1);
  assert(versions(first)[0].includes('potok-api-quizzes-net'));
  assert(first.at(-1).includes('create'));
  const unpinned = await run('pwsh',publish,'unversioned');
  assert(versions(unpinned).every(call => !call.some(arg=>arg.includes('version-id='))));
  for (const mode of ['missing','ambiguous','no-ca','version-failure']) {
    const failed = await run('pwsh',publish,mode,false);
    assert(!failed.some(c => c.includes('api-gateway')));
    if (mode !== 'version-failure') assert.equal(versions(failed).length,0);
  }
  console.log('Verified first release, no cron, retained identities, version records, invalid bindings and CLI failure');
} finally {
  await rm(dir,{recursive:true,force:true});
}
