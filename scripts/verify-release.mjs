import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const origin = process.env.RELEASE_ORIGIN || 'https://mykviz.ru';
const serverOnly = process.argv.includes('--server-only');

function check(name, ...args) {
  const path = fileURLToPath(new URL(name + '.mjs', import.meta.url));
  const { status } = spawnSync(process.execPath, [path, ...args], { stdio:'inherit', timeout:150000 });
  return status === 0;
}

// Give CDN propagation a chance, but require three consecutive successes.
let streak = 0;
for (let attempt = 1; attempt <= 7; attempt++) {
  const ok = (serverOnly || (check('check-seo', origin) && check('check-delivery', origin)))
    && check('check-public-quiz-seo', origin);
  streak = ok ? streak + 1 : 0;
  console.log('Release probe', attempt, 'consecutive passes', streak);
  if (streak === 3) break;
  if (attempt < 7) await delay(30000);
}
if (streak !== 3) throw new Error('Release verification failed. Review the previous version IDs before rollback.');
