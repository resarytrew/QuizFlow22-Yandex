import { useEffect } from 'react';
import { useUIStore } from '../../../store/useUIStore';
import LandingPage from '../../../components/LandingPage';
import { Route } from './landing';

export default function LandingRoutePage() {
  const { authModal } = Route.useSearch();
  const setAuthModalOpen = useUIStore((s) => s.setAuthModalOpen);

  useEffect(() => {
    if (authModal === 'open') setAuthModalOpen(true);
  }, [authModal, setAuthModalOpen]);

  return <LandingPage />;
}
