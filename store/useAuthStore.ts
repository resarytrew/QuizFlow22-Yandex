import { storeEvents } from './storeEvents';
import { create } from 'zustand';
import { authClient, type AuthUser } from '../services/authClient';

interface AuthStoreState {
  authInitialized: boolean;
  authRevision: number;
  user: AuthUser | null;
  session: { user: AuthUser } | null;
  isAuthenticated: boolean;
  setAuthInitialized: (initialized: boolean) => void;
  setUser: (user: AuthUser | null) => void;
  signOut: () => Promise<void>;
  reset: () => void;
}

const initialState = {
  authInitialized: false,
  authRevision: 0,
  user: null as AuthUser | null,
  session: null as { user: AuthUser } | null,
  isAuthenticated: false,
};

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  ...initialState,
  setAuthInitialized: (initialized) => set({ authInitialized: initialized }),
  setUser: (user) => {
    const previous = get().user;
    if (previous && previous.id !== user?.id) storeEvents.emit('SIGNED_OUT');
    set({ user, session: user ? { user } : null, isAuthenticated: Boolean(user), authRevision: get().authRevision + 1 });
  },
  signOut: async () => {
    const revision = get().authRevision + 1;
    set({ authRevision: revision });
    try {
      await authClient.logout();
    } catch (error) {
      console.warn('Logout request failed:', error);
    }
    if (get().authRevision !== revision) return;
    // Clear even lazy stores already in memory if the network is offline.
    storeEvents.emit('SIGNED_OUT');
    set({ user: null, session: null, isAuthenticated: false, authInitialized: true, authRevision: revision + 1 });
    storeEvents.emit('RETURN_HOME');
  },
  reset: () => set({ ...initialState, authRevision: get().authRevision + 1 }),
}));
