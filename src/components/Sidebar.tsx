import { useEffect } from 'react';
import { MessageSquare, Mic, Settings, Sparkles, X } from 'lucide-react';
import type { AppTab } from '../types';

interface SidebarProps {
  open: boolean;
  activeTab: AppTab;
  conversationCount: number;
  wakeWordEnabled: boolean;
  onSelectTab: (tab: AppTab) => void;
  onClose: () => void;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  description: string;
  Icon: typeof Mic;
}> = [
  { id: 'voice', label: 'Voice', description: 'Live assistant & orb', Icon: Mic },
  {
    id: 'chat',
    label: 'Conversations',
    description: 'Local chat history',
    Icon: MessageSquare,
  },
  { id: 'settings', label: 'Settings', description: 'Audio, AI & privacy', Icon: Settings },
];

export function Sidebar({
  open,
  activeTab,
  conversationCount,
  wakeWordEnabled,
  onSelectTab,
  onClose,
}: SidebarProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, open]);

  return (
    <div
      className={`fixed inset-0 z-50 transition-opacity duration-250 ${
        open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop scrim — clicking outside closes sidebar */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-[#02040A]/65 backdrop-blur-sm transition-opacity duration-250"
      />

      {/* Slide-in glassmorphic sidebar drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="SYNO AI navigation menu"
        className={`relative z-10 flex flex-col w-[min(288px,84vw)] h-[100dvh] bg-[#090E1D]/95 backdrop-blur-xl border-r border-white/[0.1] shadow-[16px_0_60px_rgba(2,6,23,0.72)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] pb-safe ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 min-h-[56px] pt-safe border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-[#3B82F6] via-[#6366F1] to-[#7C3AED] shadow-[0_0_24px_rgba(99,102,241,0.45)]">
              <Sparkles className="w-4 h-4 text-white" strokeWidth={2} />
            </span>
            <span className="font-display text-lg font-bold tracking-tight bg-gradient-to-r from-white via-[#C7D2FE] to-[#DDD6FE] bg-clip-text text-transparent">
              SYNO AI
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="flex items-center justify-center w-9 h-9 rounded-xl text-[#94A3B8] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8]"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto syno-scroll" aria-label="Main pages">
          {NAV_ITEMS.map(({ id, label, description, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTab(id);
                  onClose();
                }}
                aria-current={active ? 'page' : undefined}
                className={`group w-full flex items-center gap-3.5 px-3.5 py-3 rounded-2xl text-left transition-all duration-200 cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8] ${
                  active
                    ? 'bg-gradient-to-r from-[#2563EB]/25 via-[#4F46E5]/22 to-[#7C3AED]/20 border-[#818CF8]/40 text-white shadow-[0_8px_28px_rgba(79,70,229,0.2)]'
                    : 'bg-transparent border-transparent text-[#A1B0C7] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <span
                  className={`flex items-center justify-center w-10 h-10 rounded-xl shrink-0 transition-all duration-200 ${
                    active
                      ? 'bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] text-white shadow-[0_4px_16px_rgba(99,102,241,0.4)]'
                      : 'bg-white/[0.05] text-[#94A3B8] group-hover:bg-white/[0.09] group-hover:text-white'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.1 : 1.8} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-medium truncate">{label}</span>
                    {id === 'chat' && conversationCount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
                        {conversationCount}
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-[#6F809B] truncate mt-0.5">
                    {description}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        {/* Quiet Footer */}
        <div className="px-5 py-4 border-t border-white/[0.08] shrink-0">
          <p className="text-xs font-medium text-[#CBD5E1]">
            {wakeWordEnabled ? '“Hey SYNO” active' : 'SYNO AI · Smart Assistant Ready'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
  Created by Pushpraj Kumar
</p>
        </div>
      </aside>
    </div>
  );
}
