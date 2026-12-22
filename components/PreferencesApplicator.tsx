import React from 'react';
import { useApplyPreferencesToDom } from '../hooks/useApplyPreferencesToDom';

const PreferencesApplicator: React.FC = () => {
  useApplyPreferencesToDom();
  return null;
};

export default PreferencesApplicator;
