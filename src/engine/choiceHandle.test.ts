import { it, expect } from 'vitest';
import { choiceHandle } from './choiceHandle.js';

it('chooses only the matching counted or legacy port, and supports the ungraded next port', () => {
  const data = {correctOptions:['a','b']};
  expect(choiceHandle(data,['a'],['incorrect','correct-1'])).toEqual({handle:'correct-1',exact:false});
  expect(choiceHandle(data,['a'],['correct','incorrect'])).toEqual({handle:'incorrect',exact:false});
  expect(choiceHandle(data,['b','a'],['correct','incorrect'])).toEqual({handle:'correct',exact:true});
  expect(choiceHandle(data,['b','a','c'],['correct','incorrect']).handle).toBe('incorrect');
  expect(choiceHandle(data,['c'],['correct-2','default']).handle).toBe('correct-0');
  expect(choiceHandle({},['a'],['next']).handle).toBe('next');
});

it('never takes the full-credit edge with an extra wrong answer', () => {
  const data = {correctOptions:['a','b']};
  const tooMany = ['a','b','c'];
  expect(choiceHandle(data,tooMany,['correct-0','correct-1','correct-2']))
    .toEqual({handle:'correct-0',exact:false});
  expect(choiceHandle(data,tooMany,['incorrect','correct-2'])).toEqual({handle:'incorrect',exact:false});
  expect(choiceHandle(data,tooMany,['correct-2','default'])).toEqual({handle:'correct-0',exact:false});
  expect(choiceHandle(data,['a','c'],['correct-0','correct-1','correct-2']))
    .toEqual({handle:'correct-1',exact:false});
  expect(choiceHandle({},['a'],['incorrect','default'])).toEqual({handle:'next',exact:false});
});
