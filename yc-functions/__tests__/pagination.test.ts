import { describe, expect, it } from 'vitest';
import { pageRows, readPage } from '../_shared/pagination';

const first = { id:'11111111-1111-4111-8111-111111111111', cursor_time:'2026-12-19T14:25:11.123456Z', name:'Первый' };
const second = { id:'22222222-2222-4222-8222-222222222222', cursor_time:'2026-12-19T14:25:11.123455Z', name:'Второй' };
const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('stable pagination', () => {
  it('keeps PostgreSQL microseconds, uses the last visible row and hides the sort column', () => {
    const {items, next_cursor} = pageRows([first,second],1);
    expect(items).toEqual([{id:first.id,name:first.name}]);
    expect(readPage({cursor:next_cursor,limit:'1'},100)).toEqual({
      cursor:{id:first.id,time:first.cursor_time},limit:1,
    });
    expect(pageRows([second],1).next_cursor).toBeNull();
    expect(pageRows([],100)).toEqual({items:[],next_cursor:null});
    expect(readPage({},200)).toEqual({limit:200,cursor:undefined});
  });
  it.each([0,-1,201,'1.25','abc',''])('rejects invalid limit %s', limit => {
    expect(readPage({limit},200)).toBeNull();
  });
  it.each([
    'not-json','x'.repeat(241),encoded(null),encoded({}),
    encoded({id:'unknown', time:first.cursor_time}),
    encoded({id:first.id, time:'2026-02-31T12:00:00.123456Z'}),
    encoded({id:first.id, time:'2026-12-01T12:00:00.123Z'}),
    encoded({id:first.id,time:'2026-19-01T12:00:00.123456Z'}),
  ])('rejects a malformed or ambiguous cursor %s', cursor => {
    expect(readPage({cursor},100)).toBeNull();
  });
});
