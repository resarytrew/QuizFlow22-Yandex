import { storeEvents } from './storeEvents';
import { create } from 'zustand';
import type { CustomNodeType, NodeData } from '../types';

export interface AISuggestion {
  title: string;
  description: string;
  newNode: {
    type: CustomNodeType;
    data: Partial<NodeData>;
  };
}

interface AIStoreState {
  isAILoading: boolean;
  setAILoading: (loading: boolean) => void;
  aiSuggestions: AISuggestion[];
  setAISuggestions: (suggestions: AISuggestion[]) => void;
  reset: () => void;
}

const initialState = {
  isAILoading: false,
  aiSuggestions: [] as AISuggestion[],
};

export const useAIStore = create<AIStoreState>((set) => ({
  ...initialState,

  setAILoading: (loading) => set({ isAILoading: loading }),
  setAISuggestions: (suggestions) => set({ aiSuggestions: suggestions }),
  reset: () => set(initialState),
}));

storeEvents.on('SIGNED_OUT', () => useAIStore.getState().reset());
