import { it, expect } from 'vitest';
import { evaluateCondition, applyBranchEffects, textAnswerMatches } from './branchRules.js';
import { createInitialState } from './state';

it('uses the same score for condition outputs, score bonuses and results', () => {
  const state = createInitialState();
  state.score = 15;
  applyBranchEffects({source:'a',target:'b',data:{effects:[
    {variableName:'score',op:'add',value:'10'},
    {variableName:'attempts',op:'add',value:1},
    {variableName:'answer',op:'set',value:'yes'},
  ]}},state);
  expect(state.score).toBe(25);
  expect(state.variables).toEqual({attempts:1,answer:'yes'});
  expect(evaluateCondition({variable:'score',operator:'gte',conditionValue:25},state)).toBe(true);
  expect(evaluateCondition({variable:'answer',operator:'contains',value:'ye'},state)).toBe(true);
  expect(evaluateCondition({variable:'absent',operator:'>=',value:1},state)).toBe(false);
  applyBranchEffects({source:'b',target:'c',data:{effects:[
    {variableName:'score',op:'subtract',value:100},
    {variableName:'score',op:'add',value:'invalid'},
    {variableName:'attempts',op:'subtract',value:1},
  ]}},state);
  expect(state.score).toBe(0);
  expect(state.variables.attempts).toBe(0);
});

it('checks exact alternatives, uses the advertised keyword fallback, and rejects blank answers', () => {
  expect(textAnswerMatches({keyword:'  мАрС '}, 'планета Марс')).toBe(true);
  expect(textAnswerMatches({keyword:'м',acceptedAnswers:['Марс','Mars']}, ' MaRS ')).toBe(true);
  expect(textAnswerMatches({keyword:'м',acceptedAnswers:['Марс','Mars']}, 'Марсель')).toBe(false);
  expect(textAnswerMatches({acceptedAnswers:[5]}, '5')).toBe(true);
  expect(textAnswerMatches({acceptedAnswers:['  '],keyword:'  '}, 'случайный ответ')).toBe(false);
  expect(textAnswerMatches({}, '')).toBe(false);
});
