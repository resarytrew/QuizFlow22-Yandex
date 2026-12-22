import React, { useEffect, useState } from 'react';
import { PresetsSection } from './sections/PresetsSection';
import { EditorSection } from './sections/EditorSection';
import { SidebarFiltersSection } from './sections/SidebarFiltersSection';
import { SidebarSortingSection } from './sections/SidebarSortingSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { NodesVisualSection } from './sections/NodesVisualSection';
import { PerformanceSection } from './sections/PerformanceSection';
import { TemplateSection } from './quiz-settings/TemplateSection';
import { TimerSection } from './quiz-settings/TimerSection';
import { SoundSection } from './quiz-settings/SoundSection';

import { SETTINGS_SECTIONS, type SettingsSectionId } from './settingsSections';

const SECTION_CONTENT: Record<SettingsSectionId, React.ReactNode> = {
  quiz: (
    <div className="space-y-8">
      <TemplateSection />
      <SoundSection />
    </div>
  ),
  timer: <TimerSection />,
  presets: <PresetsSection />,
  editor: <EditorSection />,
  nodes: <NodesVisualSection />,
  filters: (
    <div className="space-y-8">
      <SidebarFiltersSection />
      <SidebarSortingSection />
    </div>
  ),
  interface: (
    <div className="space-y-8">
      <AppearanceSection />
      <PerformanceSection />
    </div>
  ),
};

interface CustomizationTabProps {
  activeSection: SettingsSectionId;
}

const CustomizationTab: React.FC<CustomizationTabProps> = ({ activeSection }) => {
  const [collapsed, setCollapsed] = useState(false);
  const meta = SETTINGS_SECTIONS[activeSection];

  useEffect(() => {
    setCollapsed(false);
  }, [activeSection]);

  return (
    <section
      className="animate-fade-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <button
        type="button"
        onClick={() => setCollapsed((value) => !value)}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-slate-50"
        aria-expanded={!collapsed}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${meta.accentClass}`}>
            <div className="h-5 w-5">{meta.icon}</div>
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900">{meta.title}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{meta.description}</p>
          </div>
        </div>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${collapsed ? '' : 'rotate-90'}`}
          aria-hidden="true"
        >
          <path d="m9 5 7 7-7 7" />
        </svg>
      </button>

      {!collapsed && (
        <div className="animate-slide-down border-t border-slate-200 p-5 md:p-6">
          {SECTION_CONTENT[activeSection]}
        </div>
      )}
    </section>
  );
};

export default CustomizationTab;
