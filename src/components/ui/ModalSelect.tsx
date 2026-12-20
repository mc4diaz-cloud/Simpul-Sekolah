import React, { useMemo, useState } from 'react';
import { ChevronDown, Check, Search, ListFilter } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

export interface ModalSelectOption {
  value: string;
  label: string;
  description?: string;
  group?: string;
}

export interface ModalSelectProps {
  id?: string;
  ariaLabel?: string;
  modalTitle: string;
  modalSubtitle?: string;
  value: string;
  options: ModalSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  triggerSize?: 'sm' | 'md';
}

export function filterModalSelectOptions(
  options: ModalSelectOption[],
  query: string
): ModalSelectOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      (opt.description || '').toLowerCase().includes(q) ||
      (opt.group || '').toLowerCase().includes(q)
  );
}

export const ModalSelect: React.FC<ModalSelectProps> = ({
  id,
  ariaLabel,
  modalTitle,
  modalSubtitle,
  value,
  options,
  onChange,
  placeholder = 'Pilih opsi...',
  disabled = false,
  searchable,
  className = '',
  triggerSize = 'md',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const showSearch = searchable ?? options.length >= 5;

  const filteredOptions = useMemo(
    () => filterModalSelectOptions(options, query),
    [options, query]
  );

  const groupedSections = useMemo(() => {
    const groups = new Map<string, ModalSelectOption[]>();
    for (const opt of filteredOptions) {
      const key = opt.group || '';
      const bucket = groups.get(key) || [];
      bucket.push(opt);
      groups.set(key, bucket);
    }
    return Array.from(groups.entries());
  }, [filteredOptions]);

  const handleOpen = () => {
    if (disabled) return;
    setQuery('');
    setOpen(true);
  };

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const sizeClass =
    triggerSize === 'sm' ? 'px-2.5 py-1.5 text-xs min-h-[34px]' : 'px-3 py-2 text-sm min-h-[40px]';

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel || modalTitle}
        onClick={handleOpen}
        className={`w-full inline-flex items-center justify-between gap-2 bg-white border border-slate-300 rounded-lg text-left text-slate-900 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${sizeClass} ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-slate-900' : 'text-slate-400'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
      </button>

      <ModalDialog
        open={open}
        onClose={() => setOpen(false)}
        title={modalTitle}
        subtitle={modalSubtitle || 'Pilih salah satu opsi di bawah ini.'}
        icon={<ListFilter className="w-4 h-4 text-blue-900" />}
        size={options.length >= 8 ? 'lg' : 'sm'}
        footer={
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors"
          >
            Batal
          </button>
        }
      >
        <div className="space-y-3">
          {showSearch && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari pilihan..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-900"
              />
            </div>
          )}

          {filteredOptions.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Tidak ada pilihan yang cocok dengan &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div role="listbox" aria-label={modalTitle} className="space-y-4">
              {groupedSections.map(([groupName, items]) => (
                <div key={groupName || '__default__'} className="space-y-1.5">
                  {groupName && (
                    <div className="text-[11px] font-semibold text-slate-500 px-1">
                      {groupName}
                    </div>
                  )}
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {items.map((opt) => {
                      const active = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => handleSelect(opt.value)}
                          className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-900 ${
                            active
                              ? 'bg-blue-50/80 text-blue-950'
                              : 'bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className={`text-sm ${active ? 'font-semibold' : 'font-medium'}`}>
                              {opt.label}
                            </div>
                            {opt.description && (
                              <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                {opt.description}
                              </div>
                            )}
                          </div>
                          {active && <Check className="w-4 h-4 text-blue-900 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>
    </>
  );
};
