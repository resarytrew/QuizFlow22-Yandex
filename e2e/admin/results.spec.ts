import { readFileSync } from 'node:fs';
import { expect, test } from './fixture';

test('a lost acknowledgment after commit is retried once and counts as one play', async ({
  page, baseURL, isMobile,
}) => {
  if (baseURL !== 'http://127.0.0.1:4178') throw new Error('Local test router required');
  const fixtures = JSON.parse(readFileSync('.cache/admin-e2e.json', 'utf8'));
  const as = (role: 'owner' | 'moderator') => ({
    Origin: baseURL, Cookie: 'qf_session=' + fixtures[role].token,
  });
  const created = await page.request.post('/api/quizzes', {
    headers: as('owner'),
    data: {
      name: 'Receipt check', visibility:'public',
      quiz_data: {
        templateId: 'default',
        nodes: [
          {id:'s', type:'startNode', data:{}},
          {id:'q', type:'questionNode', data:{question:'Столица Урала?', answers:[{id:'a', text:'Екатеринбург'}]}},
          {id:'r', type:'resultNode', data:{title:'Готово'}},
        ],
        edges: [
          {id:'sq',source:'s',target:'q'},
          {id:'qr',source:'q',target:'r',sourceHandle:'a',data:{effects:[{variableName:'score',op:'set',value:7}]}},
        ],
      },
    },
  });
  expect(created.status()).toBe(201);
  const {id} = await created.json();
  try {
    const approval = await page.request.post('/api/admin/quiz-moderation', {
      headers: as('moderator'), data:{quiz_id:id,moderation_status:'approved'},
    });
    expect(approval.status()).toBe(200);
    const submissions: string[] = [];
    const replies: Array<{status:number; id:string; replayed?:boolean}> = [];
    // Only the acknowledgment is lost. Both requests go to the real local
    // handler and PostgreSQL. Never forward to a configured external origin.
    await page.route('**/api/results', async route => {
      const body = route.request().postData()!;
      submissions.push(body);
      const response = await page.request.post('/api/results', {
        headers:{Origin:baseURL,'Content-Type':'application/json'}, data:body, maxRedirects:0,
      });
      try {
        const saved = await response.json();
        replies.push({status:response.status(), id:saved.id, replayed:saved.replayed});
        if (replies.length === 1 && response.status() === 201) {
          await route.fulfill({status:502,json:{error:'lost_acknowledgment'}});
        } else {
          await route.fulfill({response});
        }
      } finally {
        await response.dispose();
      }
    });
    await page.goto(isMobile ? '/#/play/' + id : '/play.html?play=' + id);
    const player = isMobile ? page.frameLocator('iframe[title="Quiz Player"]') : page;
    await player.getByText('Екатеринбург', {exact:true}).click();
    const retry = player.getByRole('button', {name:'Повторить',exact:true});
    await expect(retry).toBeVisible();
    expect(replies.map(r => r.status)).toEqual([201]);
    await retry.click();
    await expect.poll(() => replies.length).toBe(2);
    await expect(player.getByText(/Не удалось подтвердить|Отправляем результат/)).toHaveCount(0);
    expect(submissions).toHaveLength(2);
    expect(submissions[0] === submissions[1]).toBe(true);
    expect(replies[1]).toEqual({status:200,id:replies[0].id,replayed:true});
    const analytics = await page.request.get('/api/results?quiz_id=' + id, {headers:as('owner')});
    expect(analytics.status()).toBe(200);
    expect(await analytics.json()).toMatchObject({
      summary:{totalSessions:1,completed:1,avgScore:7},
      results:[{id:replies[0].id,score:7,final_node_title:'Готово'}],
    });
  } finally {
    await page.request.delete('/api/quizzes/' + id, {headers:as('owner')});
  }
});
