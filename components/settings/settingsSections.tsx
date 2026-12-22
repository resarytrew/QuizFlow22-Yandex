import type React from 'react';

export type SettingsSectionId =
  | 'quiz'
  | 'timer'
  | 'presets'
  | 'editor'
  | 'nodes'
  | 'filters'
  | 'interface';

interface SectionMeta {
  title: string;
  description: string;
  accentClass: string;
  icon: React.ReactNode;
}

export const SETTINGS_SECTIONS: Record<SettingsSectionId, SectionMeta> = {
  quiz: {
    title: 'Настройки квиза',
    description: 'Шаблон оформления и звуковое сопровождение текущего квиза.',
    accentClass: 'bg-amber-100 text-amber-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="13.5" cy="6.5" r="1.5" />
        <circle cx="17.5" cy="10.5" r="1.5" />
        <circle cx="8.5" cy="7.5" r="1.5" />
        <circle cx="6.5" cy="12.5" r="1.5" />
        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.12-.29-.29-.44-.66-.44-1.13 0-.94.73-1.69 1.67-1.69h1.88c2.86 0 5.18-2.33 5.18-5.18C21.5 6.08 17.25 2 12 2Z" />
      </svg>
    ),
  },
  timer: {
    title: 'Таймер',
    description: 'Общее время прохождения и действие после окончания отсчёта.',
    accentClass: 'bg-rose-100 text-rose-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2.5M9 2h6M12 2v3" />
      </svg>
    ),
  },
  presets: {
    title: 'Пресеты',
    description: 'Сохранённые наборы настроек для быстрого переключения.',
    accentClass: 'bg-violet-100 text-violet-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
        <path d="M8 3v6h8V4M8 21v-7h8v7" />
      </svg>
    ),
  },
  editor: {
    title: 'Редактор',
    description: 'Холст, сетка, направляющие и поведение рабочего пространства.',
    accentClass: 'bg-sky-100 text-sky-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M8 3v18M3 8h18" />
      </svg>
    ),
  },
  nodes: {
    title: 'Ноды',
    description: 'Размер, компактность и визуальные элементы карточек нод.',
    accentClass: 'bg-emerald-100 text-emerald-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
        <path d="M10 6.5h4a3.5 3.5 0 0 1 3.5 3.5v4" />
      </svg>
    ),
  },
  filters: {
    title: 'Фильтры панели',
    description: 'Видимость и порядок Free/Pro-нод в левой палитре.',
    accentClass: 'bg-indigo-100 text-indigo-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 5h16M7 12h10M10 19h4" />
      </svg>
    ),
  },
  interface: {
    title: 'Интерфейс',
    description: 'Тема, цвета, шрифты и режимы производительности.',
    accentClass: 'bg-slate-200 text-slate-600',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 3a9 9 0 1 0 9 9c0-1.1-.9-2-2-2h-2.2a2 2 0 0 1-1.8-2.9l1.1-2.2A9 9 0 0 0 12 3Z" />
        <circle cx="7.5" cy="11.5" r=".5" fill="currentColor" />
        <circle cx="10" cy="7.5" r=".5" fill="currentColor" />
        <circle cx="14.5" cy="7" r=".5" fill="currentColor" />
      </svg>
    ),
  },
};
