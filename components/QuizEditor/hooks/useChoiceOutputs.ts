import { useMemo } from 'react';
import { useShallow } from 'zustand/shallow';
import { useCanvasStore } from '../../../store/useCanvasStore';
import type { MultipleChoiceNodeData } from '../../../types';
import { choiceOutputs } from '../../../utils/quizAnswers';

// Both the inspector and the canvas must use the ports the runner can take.
// Keep existing, now unreachable ports visible so the author can edit them.
export function useChoiceOutputs(id: string, data: MultipleChoiceNodeData) {
  const handles = useCanvasStore(useShallow(state => state.edges
    .filter(edge => edge.source === id)
    .map(edge => edge.sourceHandle || 'default')));
  return useMemo(() => {
    const count = new Set(data.correctOptions).size;
    const active = choiceOutputs({ ...data }, handles).map(output => output.id);
    const ports = new Set([...active, ...handles]);
    const rank = (key: string) => {
      if (key === 'default') return Infinity;
      if (key === 'correct') return count;
      if (key === 'incorrect') return 0;
      return /^correct-\d+$/.test(key) ? Number(key.slice(8)) : -1;
    };
    return [...ports].sort((a,b) => rank(b) - rank(a)).map(key => {
      const value = rank(key);
      const exact = count > 0 && value === count;
      const label = key === 'default' ? '↪' : key === 'correct' ? '✓' :
        key === 'incorrect' ? '✕' : key === 'next' ? '→' : value >= 0 ? String(value) : '?';
      const fullLabel = key === 'default' ? 'По умолчанию' : key === 'next' ? 'Далее' :
        exact ? 'Всё верно' : value === 0 ? 'Неверно' : value > 0 ? value + ' из ' + count : key;
      const unused = key !== 'default' && !active.includes(key);
      const color = unused || key === 'default' || key === 'next' ? '#475569' :
        exact ? '#15803d' : value === 0 ? '#b91c1c' : '#92400e';
      return { id:key, label, color, fullLabel:unused ? fullLabel + ' (недоступен)' : fullLabel };
    });
  }, [data, handles]);
}
