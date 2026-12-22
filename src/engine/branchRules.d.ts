import type { NodeData, QuizEdge, QuizState } from './types';

type BranchState = Pick<QuizState, 'score' | 'variables'>;

export function evaluateCondition(data: NodeData, state: Readonly<BranchState>): boolean;
export function applyBranchEffects(edge: QuizEdge, state: BranchState): void;
export function textAnswerMatches(data: {acceptedAnswers?: unknown[]; keyword?: string}, input: string): boolean;
export function nextScore(current: number, operation: string, value: unknown): number;
