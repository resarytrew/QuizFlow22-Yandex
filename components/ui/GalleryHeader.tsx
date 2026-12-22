import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

interface Props {
  name: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  actions: ReactNode;
  children?: ReactNode;
}

export default function GalleryHeader({name, label, placeholder, value, onChange, actions, children}: Props) {
  return (
    <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 backdrop-blur-xl">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3 sm:py-4 grid grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 sm:gap-4">
        <Link to="/" aria-label="Поток — главная" className="flex items-center gap-2 sm:gap-3">
          <img src="/assets/landing/potok-mark.svg" alt="" width="36" height="25" />
          <span className="text-lg font-semibold tracking-tight text-gray-900">Поток</span>
        </Link>
        <div className="col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 w-full sm:max-w-md mx-auto relative">
          <svg aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input id={name} name={name} type="text" maxLength={200} aria-label={label} placeholder={placeholder}
            value={value} onChange={event => onChange(event.target.value)}
            className="block w-full min-w-0 bg-gray-50 border border-gray-300 rounded-2xl py-2.5 pl-11 pr-4 text-base sm:text-sm text-gray-900 placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-700 focus:bg-white" />
        </div>
        <div className="row-start-1 col-start-2 sm:col-start-3 flex items-center gap-3 justify-self-end">
          {actions}
        </div>
      </div>
      {children}
    </header>
  );
}
