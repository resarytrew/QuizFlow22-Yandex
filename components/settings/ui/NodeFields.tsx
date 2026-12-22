import React from 'react';
import { useUIStore } from '../../../store/useUIStore';
import { getRutubeId } from '../../../utils/videoUtils';
import { parseMarkdown } from '../../../utils/parseText';

export const SettingsSection = ({ title, children }: { title: string, children?: React.ReactNode }) => (
    <div className="space-y-4 border-t border-gray-200/75 pt-6 first:border-t-0 first:pt-0">
        <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wider px-1">{title}</h3>
        <div className="space-y-4">
            {children}
        </div>
    </div>
);

const slugifyFieldName = (value: string): string => {
    const slug = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9а-яё]+/gi, '-')
        .replace(/^-+|-+$/g, '');

    return slug || 'field';
};

const useFieldIdentity = (prefix: string, label?: string, id?: string, name?: string) => {
    const generatedId = React.useId().replace(/[^a-z0-9_-]+/gi, '');
    const fieldId = id || `${prefix}-${label ? slugifyFieldName(label) : generatedId}`;
    return {
        id: fieldId,
        name: name || fieldId,
    };
};

export const Input = ({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) => {
    const field = useFieldIdentity('settings-input', label, props.id, props.name);
    return (
        <div>
            <label htmlFor={field.id} className="block text-sm font-medium text-gray-600 mb-1.5 px-1">{label}</label>
            <input id={field.id} name={field.name} className="w-full bg-slate-50 border border-slate-200/80 rounded-lg py-2.5 px-3.5 text-sm text-gray-800 placeholder-gray-400 transition-all duration-200 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:outline-none" {...props} />
        </div>
    );
};

export const Textarea = ({ label, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) => {
    const field = useFieldIdentity('settings-textarea', label, props.id, props.name);
    return (
        <div>
            <label htmlFor={field.id} className="block text-sm font-medium text-gray-600 mb-1.5 px-1">{label}</label>
            <textarea id={field.id} name={field.name} className="w-full bg-slate-50 border border-slate-200/80 rounded-lg py-2.5 px-3.5 text-sm text-gray-800 placeholder-gray-400 transition-all duration-200 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:outline-none" {...props} />
        </div>
    );
};

export const Select = ({ label, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string, children: React.ReactNode }) => {
    const field = useFieldIdentity('settings-select', label, props.id, props.name);
    return (
        <div>
            <label htmlFor={field.id} className="block text-sm font-medium text-gray-600 mb-1.5 px-1">{label}</label>
            <select id={field.id} name={field.name} className="w-full bg-slate-50 border border-slate-200/80 rounded-lg py-2.5 px-3.5 text-sm text-gray-800 transition-all duration-200 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:outline-none appearance-none bg-no-repeat bg-right pr-8" style={{ backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e")`, backgroundPosition: 'right 0.5rem center', backgroundSize: '1.5em 1.5em' }} {...props}>
                {children}
            </select>
        </div>
    );
};

export const Checkbox = ({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) => {
    const field = useFieldIdentity('settings-checkbox', label, props.id, props.name);
    return (
        <label htmlFor={field.id} className="flex items-center gap-3 bg-slate-50 border border-slate-200/80 rounded-lg py-3 px-3.5 cursor-pointer hover:bg-slate-100 transition-colors has-[:checked]:bg-indigo-50 has-[:checked]:border-indigo-300">
            <input id={field.id} name={field.name} type="checkbox" className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500/50" {...props} />
            <span className="text-sm text-gray-700 font-medium">{label}</span>
        </label>
    );
};

export const HelperText = ({ children }: { children?: React.ReactNode }) => (
    <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200/75 p-2.5 rounded-lg">{children}</p>
);

export const MarkdownPreview = ({ text }: { text?: string }) => {
    if (!text) return null;
    return (
        <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5 px-1">Предпросмотр</label>
            <div
                className="prose prose-sm max-w-none bg-white border border-gray-200/80 rounded-lg p-3.5 min-h-[60px] text-sm text-gray-700"
                dangerouslySetInnerHTML={{ __html: parseMarkdown(text) }}
            />
        </div>
    );
};

export const UrlInput = ({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) => {
    const openAssetManager = useUIStore(s => s.openAssetManager);
    const field = useFieldIdentity('settings-url', label, props.id, props.name);

    const handlePick = () => {
        openAssetManager((url) => {
            if (props.onChange) {
                 const event = {
                    target: { value: url }
                } as React.ChangeEvent<HTMLInputElement>;
                props.onChange(event);
            }
        });
    };

    return (
        <div>
            <label htmlFor={field.id} className="block text-sm font-medium text-gray-600 mb-1.5 px-1">{label}</label>
            <div className="flex gap-2">
                <input id={field.id} name={field.name} className="w-full bg-slate-50 border border-slate-200/80 rounded-lg py-2.5 px-3.5 text-sm text-gray-800 placeholder-gray-400 transition-all duration-200 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:outline-none" {...props} />
                <button
                    onClick={handlePick}
                    className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-lg border border-indigo-200 transition-colors flex items-center justify-center shrink-0"
                    title="Выбрать из медиатеки"
                >
                     <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                </button>
            </div>
        </div>
    );
};

export const VideoUrlInput = ({ label, isRequired, onRequiredChange, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string, isRequired?: boolean, onRequiredChange?: (val: boolean) => void }) => {
    const field = useFieldIdentity('settings-video-url', label, props.id, props.name);
    const requiredFieldId = `${field.id}-required-watch`;

    const isValidRutube = (url: string) => {
        if (!url) return true;
        return !!getRutubeId(url);
    };

    const hasVideo = !!props.value && isValidRutube(props.value as string);

    return (
        <div className="space-y-2">
            <div>
                <label htmlFor={field.id} className="block text-sm font-medium text-gray-600 mb-1.5 px-1 flex items-center gap-2">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-rose-500">
                        <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
                        <line x1="7" y1="2" x2="7" y2="22"></line>
                        <line x1="17" y1="2" x2="17" y2="22"></line>
                        <line x1="2" y1="12" x2="22" y2="12"></line>
                        <line x1="2" y1="7" x2="7" y2="7"></line>
                        <line x1="2" y1="17" x2="7" y2="17"></line>
                        <line x1="17" y1="17" x2="22" y2="17"></line>
                        <line x1="17" y1="7" x2="22" y2="7"></line>
                    </svg>
                    {label}
                </label>
                <input
                    id={field.id}
                    name={field.name}
                    className="w-full bg-slate-50 border border-slate-200/80 rounded-lg py-2.5 px-3.5 text-sm text-gray-800 placeholder-gray-400 transition-all duration-200 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:outline-none"
                    placeholder="https://rutube.ru/video/..."
                    {...props}
                    onChange={(e) => {
                        props.onChange?.(e);
                    }}
                />
                {props.value && !isValidRutube(props.value as string) && (
                    <p className="text-xs text-red-500 mt-1 px-1">Некорректная ссылка на RuTube</p>
                )}
            </div>
            {hasVideo && onRequiredChange && (
                 <label htmlFor={requiredFieldId} className="flex items-center gap-2 cursor-pointer p-2 bg-rose-50 rounded-lg border border-rose-100">
                    <input
                        id={requiredFieldId}
                        name={requiredFieldId}
                        type="checkbox"
                        className="h-4 w-4 rounded border-gray-300 text-rose-600 focus:ring-rose-500"
                        checked={isRequired || false}
                        onChange={(e) => onRequiredChange(e.target.checked)}
                    />
                    <span className="text-xs font-semibold text-rose-800">
                        Блокировать переход до конца видео
                    </span>
                 </label>
            )}
        </div>
    );
};

// --- Node Sound Settings Component ---
