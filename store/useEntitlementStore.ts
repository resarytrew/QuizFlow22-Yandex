import { storeEvents } from './storeEvents';
import { PLANS } from '../yc-functions/_shared/plans';
import { create } from 'zustand';
import { api } from '../services/apiClient';
import { useAuthStore } from './useAuthStore';
import type { Entitlement, Plan, Subscription } from '../types';

interface EntitlementState {
  initialized: boolean;
  loading: boolean;
  entitlement: Entitlement;
  subscription: Subscription | null;
  plans: Plan[];
  lastError: string | null;
  networkUnreachable: boolean;

  reset: () => void;
  refresh: (userId: string) => Promise<void>;
  hasFeature: (feature: keyof Entitlement['features']) => boolean;
  isPro: () => boolean;
}

const FREE_ENTITLEMENT: Entitlement = {
  plan: 'free',
  features: {
    max_quizzes: PLANS.free.quizzes,
    ai_tier: PLANS.free.aiTier,
    hide_branding: false,
    premium_templates: false,
    unlimited_logic: false,
  },
  valid_until: null,
  source: 'system',
};

let active: { userId: string; promise: Promise<void> } | undefined;
let generation = 0;

export const useEntitlementStore = create<EntitlementState>((set, get) => ({
  initialized: false,
  loading: false,
  entitlement: FREE_ENTITLEMENT,
  subscription: null,
  plans: [],
  lastError: null,
  networkUnreachable: false,

  reset: () => {
    generation++;
    active = undefined;
    set({
      initialized: false,
      loading: false,
      entitlement: FREE_ENTITLEMENT,
      subscription: null,
      plans: [],
      lastError: null,
      networkUnreachable: false,
    });
  },

  refresh: (userId: string) => {
    if (useAuthStore.getState().user?.id !== userId) return Promise.resolve();
    if (active?.userId === userId) return active.promise;
    const token = ++generation;
    const isCurrent = () => generation === token && useAuthStore.getState().user?.id === userId;
    const promise = (async () => {
    set({ loading: true, lastError: null, networkUnreachable: false });
    try {
      const data = await api.getEntitlement();
      if (!isCurrent()) return;

      set({
        initialized: true,
        loading: false,
        entitlement: {
          plan: data.tier || 'free',
          features: {
            ...data.features,
            max_quizzes: data.quizzes_limit,
            ai_tier: PLANS[data.tier].aiTier,
            hide_branding: data.features?.hide_branding ?? (data.tier === 'pro'),
            premium_templates: data.features?.premium_templates ?? (data.tier === 'pro'),
            unlimited_logic: data.features?.unlimited_logic ?? (data.tier === 'pro'),
          },
          valid_until: data.current_period_end || null,
          source: data.source ?? 'system',
        },
        plans: data.plans ?? [],
        subscription: data.subscription ?? null,
        lastError: null,
      });
    } catch (e) {
      if (!isCurrent()) return;
      const isNetworkError = e instanceof TypeError && /fetch/i.test(e.message);
      if (isNetworkError) {
        if (import.meta.env.DEV) {
          console.debug('[entitlement] refresh unreachable (using FREE):', e.message);
        } else {
          console.warn('[entitlement] refresh failed (network):', e.message);
        }
        set({
          initialized: true,
          loading: false,
          networkUnreachable: true,
          lastError: (e as Error).message,
        });
      } else {
        console.warn('[entitlement] refresh failed:', e);
        set({
          initialized: true,
          loading: false,
          entitlement: FREE_ENTITLEMENT,
          subscription: null,
          plans: [],
          lastError: e instanceof Error ? e.message : 'unknown',
        });
      }
    }
    })().finally(() => { if (token === generation) active = undefined; });
    active = { userId, promise };
    return promise;
  },

  hasFeature: (feature) => {
    const ent = get().entitlement;
    if (ent.plan === 'pro') return true;
    const v = ent.features[feature];
    switch (feature) {
      case 'hide_branding':
      case 'premium_templates':
      case 'unlimited_logic':
        return Boolean(v);
      case 'max_quizzes':
        return v === null || (typeof v === 'number' && v >= 1);
      case 'ai_tier':
        return v === 'basic' || v === 'advanced' || v === 'premium';
      default:
        return Boolean(v);
    }
  },

  isPro: () => get().entitlement.plan === 'pro',
}));

storeEvents.on('SIGNED_OUT', () => useEntitlementStore.getState().reset());
