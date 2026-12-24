import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Check,
  Copy,
  MessageSquare,
  MessageSquarePlus,
  RotateCcw,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { ChatMessage, ConversationThread } from '../types';
import { formatLatency, formatThreadDate, formatTime } from '../utils/language';

interface ChatViewProps {
  threads: ConversationThread[];
  activeThreadId: string;
  isThinking: boolean;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onClearActiveThread: () => void;
  onDeleteThread: (threadId: string) => void;
  onReplayMessage: (msg: ChatMessage) => void;
  onRetryMessage: (errorMsgId: string) => void;
  onSendMessage: (text: string) => void;
}

export function ChatView({
  threads,
  activeThreadId,
  isThinking,
  onSelectThread,
  onNewThread,
  onClearActiveThread,
  onDeleteThread,
  onReplayMessage,
  onRetryMessage,
  onSendMessage,
}: ChatViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const messages = activeThread?.messages ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeThreadId]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(draft);
    setDraft('');
  };

  const handleSelectCard = (threadId: string) => {
    onSelectThread(threadId);
    setMobileShowThread(true);
  };

  const handleCreateNew = () => {
    onNewThread();
    setMobileShowThread(true);
  };

  const getThreadPreview = (thread: ConversationThread) => {
    const last = [...thread.messages].reverse().find((m) => !m.error && m.text.trim().length > 0);
    if (!last) return 'No messages yet — tap to start asking SYNO AI.';
    const prefix = last.role === 'user' ? 'You: ' : 'SYNO AI: ';
    const clean = last.text.replace(/\s+/g, ' ').trim();
    const combined = `${prefix}${clean}`;
    return combined.length > 96 ? `${combined.slice(0, 96)}…` : combined;
  };

  return (
    <div className="h-full w-full min-h-0 flex flex-col lg:grid lg:grid-cols-[336px_1fr] overflow-hidden">
      {/* Left Panel: Glassmorphic Conversation Cards */}
      <aside
        className={`${
          mobileShowThread ? 'hidden lg:flex' : 'flex'
        } flex-col min-h-0 h-full w-full lg:border-r border-white/[0.08] bg-[#070B18]/65 backdrop-blur-md overflow-hidden`}
      >
        <div className="px-3 sm:px-5 py-3 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-2.5 shrink-0">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold text-white tracking-tight truncate">
              Conversations
            </h1>
            <p className="text-xs text-[#7B8AA5] mt-0.5 truncate">
              {threads.length} {threads.length === 1 ? 'chat' : 'chats'} stored locally
            </p>
          </div>
          <button
            type="button"
            onClick={handleCreateNew}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 sm:px-3.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#7C3AED] hover:from-[#3B82F6] hover:to-[#8B5CF6] text-white text-xs font-medium shadow-[0_6px_20px_rgba(79,70,229,0.32)] transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden syno-scroll p-2.5 sm:p-3.5 space-y-2.5">
          {threads.map((thread) => {
            const active = thread.id === activeThread?.id;
            const msgCount = thread.messages.length;
            const dateLabel = formatThreadDate(thread.updatedAt || thread.createdAt);

            return (
              <div
                key={thread.id}
                className={`group relative w-full rounded-2xl border p-3 sm:p-3.5 transition-all duration-200 ${
                  active
                    ? 'bg-gradient-to-br from-[#1A2348]/95 via-[#181F40]/90 to-[#241A47]/90 border-[#818CF8]/45 shadow-[0_10px_30px_rgba(59,130,246,0.16)]'
                    : 'bg-[#0C1223]/75 border-white/[0.07] hover:bg-[#111932]/85 hover:border-white/[0.14]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectCard(thread.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8] rounded-lg"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex items-center justify-center w-8 h-8 rounded-xl shrink-0 transition-colors ${
                          active
                            ? 'bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] text-white'
                            : 'bg-white/[0.06] text-[#94A3B8] group-hover:text-white'
                        }`}
                      >
                        <MessageSquare className="w-4 h-4" strokeWidth={1.9} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-semibold text-white truncate">
                          {thread.title}
                        </h2>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#8A99B3] mt-0.5">
                          <CalendarDays className="w-3 h-3 shrink-0 text-[#64748B]" />
                          <span className="truncate">{dateLabel}</span>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#94A3B8] leading-relaxed mt-2.5 line-clamp-2">
                      {getThreadPreview(thread)}
                    </p>

                    <div className="flex items-center gap-2 mt-2.5 text-[11px] text-[#6F809B]">
                      <span className="font-mono tabular-nums">
                        {msgCount} {msgCount === 1 ? 'message' : 'messages'}
                      </span>
                      {active && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#A5B4FC] font-medium">Open</span>
                        </>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteThread(thread.id);
                    }}
                    aria-label={`Delete conversation ${thread.title}`}
                    title="Delete conversation"
                    className="flex items-center justify-center w-8 h-8 rounded-xl text-[#64748B] hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Panel: Active Thread Messages & Composer */}
      <section
        className={`${
          mobileShowThread ? 'flex' : 'hidden lg:flex'
        } flex-col min-h-0 h-full w-full overflow-hidden`}
      >
        {/* Active Thread Header */}
        <div className="px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-white/[0.08] bg-[#070B18]/75 backdrop-blur-md flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileShowThread(false)}
              aria-label="Back to conversations"
              className="lg:hidden flex items-center justify-center w-9 h-9 rounded-xl bg-white/[0.05] border border-white/[0.08] text-[#CBD5E1] hover:text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] sm:text-base font-semibold text-white truncate">
                {activeThread?.title ?? 'New conversation'}
              </h2>
              <p className="text-[11px] text-[#7B8AA5] truncate">
                {activeThread ? formatThreadDate(activeThread.updatedAt || activeThread.createdAt) : ''}
                {messages.length > 0 ? ` · ${messages.length} ${messages.length === 1 ? 'message' : 'messages'}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onClearActiveThread}
                aria-label="Clear active conversation"
                className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 rounded-xl bg-[#0D1326] border border-white/[0.08] text-xs font-medium text-[#A1B0C7] hover:text-rose-200 hover:border-rose-500/35 hover:bg-rose-500/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden syno-scroll px-3 sm:px-6 py-4 sm:py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full min-h-[240px] text-center px-4">
              <span className="flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-[#2563EB]/20 to-[#7C3AED]/20 border border-[#818CF8]/25 mb-4">
                <MessageSquare className="w-6 h-6 text-[#A5B4FC]" strokeWidth={1.7} />
              </span>
              <p className="font-display text-lg font-medium text-white mb-1.5">
                Start a conversation with SYNO AI
              </p>
              <p className="text-sm text-[#7B8AA5] max-w-[36ch] leading-relaxed">
                Ask in Hindi, English, or Hinglish below. All chats stay saved locally on this device with no login or cloud database.
              </p>
            </div>
          ) : (
            <div className="w-full max-w-none lg:max-w-3xl mx-auto space-y-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <article key={msg.id} className={isUser ? 'pl-5 sm:pl-14 lg:pl-16' : 'pr-0 sm:pr-10 lg:pr-12'}>
                    <div
                      className={`flex items-center gap-2 text-xs text-[#64748B] mb-1.5 ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span className="font-medium text-[#94A3B8]">{isUser ? 'You' : 'SYNO AI'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                      {!isUser && !msg.isStreaming && !msg.error && msg.latencyMs !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#A5B4FC]">
                            {formatLatency(msg.firstTokenMs ?? msg.latencyMs)}
                          </span>
                        </>
                      )}
                    </div>

                    {msg.error ? (
                      <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-4 py-3 text-sm text-rose-200 leading-relaxed">
                        <p>{msg.error}</p>
                        <button
                          type="button"
                          onClick={() => onRetryMessage(msg.id)}
                          className="mt-2 inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`w-full rounded-2xl px-3.5 sm:px-4 py-3 text-[15px] leading-[1.6] whitespace-pre-wrap break-words backdrop-blur-sm ${
                          isUser
                            ? 'bg-gradient-to-br from-[#1D2B53] to-[#271F4A] text-[#F4F6FF] border border-[#818CF8]/25 shadow-[0_6px_20px_rgba(37,99,235,0.12)]'
                            : 'bg-[#0C1223]/90 text-[#E6ECF8] border border-white/[0.08]'
                        }`}
                      >
                        {msg.text || (msg.isStreaming ? '…' : '')}
                      </div>
                    )}

                    {!isUser && !msg.isStreaming && !msg.error && msg.text && (
                      <div className="flex items-center gap-1 mt-1.5">
                        <button
                          type="button"
                          onClick={() => onReplayMessage(msg)}
                          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 text-xs text-[#94A3B8] hover:text-white hover:bg-white/[0.05] rounded-lg transition-colors cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Speak</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.text)}
                          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 text-xs text-[#94A3B8] hover:text-white hover:bg-white/[0.05] rounded-lg transition-colors cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#A78BFA]" />
                              <span className="text-[#A78BFA]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Message Input Bar (fixed cleanly at bottom of screen) */}
        <form
          onSubmit={handleSubmit}
          className="px-3 sm:px-6 py-2.5 sm:py-3.5 border-t border-white/[0.08] bg-[#060913]/95 backdrop-blur-md shrink-0 pb-safe"
        >
          <div className="w-full max-w-none lg:max-w-3xl mx-auto flex items-center gap-2 sm:gap-2.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask in Hindi, English, or Hinglish…"
              className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-[#0D1324] border border-white/[0.1] text-base sm:text-sm text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#818CF8]/60 transition-colors"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isThinking}
              aria-label="Send message"
              className="flex items-center justify-center w-11 h-11 shrink-0 rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] hover:from-[#60A5FA] hover:to-[#8B5CF6] text-white shadow-[0_6px_18px_rgba(99,102,241,0.3)] transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ArrowUp className="w-[18px] h-[18px]" />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
