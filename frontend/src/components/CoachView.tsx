import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api/client';
import { CRISIS_HELP_TEXT, hasCrisisKeywords } from '../lib/crisisCheck';
import { SafeMarkdown } from '../lib/markdown';
import type {
  CoachConversationSummary,
  CoachMemoryItem,
  CoachMessageItem,
} from '../types/detox';

interface CoachViewProps {
  isAuthenticated: boolean;
  onOpenAuth: () => void;
  onToast: (msg: string) => void;
}

export function CoachView({
  isAuthenticated,
  onOpenAuth,
  onToast,
}: CoachViewProps): React.ReactElement {
  const [section, setSection] = useState<'chat' | 'memories'>('chat');
  const [conversations, setConversations] = useState<CoachConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CoachMessageItem[]>([]);
  const [memories, setMemories] = useState<CoachMemoryItem[]>([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [crisisShown, setCrisisShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await api.listCoachConversations();
      setConversations(list);
    } catch {
      // ignore transient error
    }
  }, [isAuthenticated]);

  const loadMemories = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await api.listCoachMemories();
      setMemories(list);
    } catch {
      // ignore transient error
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      setConversations([]);
      setActiveConvId(null);
      setMessages([]);
      setMemories([]);
      return;
    }
    void loadConversations();
    void loadMemories();
  }, [isAuthenticated, loadConversations, loadMemories]);

  const handleOpenConversation = async (id: string): Promise<void> => {
    setError(null);
    setCrisisShown(false);
    try {
      const detail = await api.getCoachConversation(id);
      setActiveConvId(detail.id);
      setMessages(detail.messages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load conversation.');
    }
  };

  const handleNewChat = (): void => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveConvId(null);
    setMessages([]);
    setCrisisShown(false);
    setError(null);
  };

  const handleDeleteConversation = async (id: string): Promise<void> => {
    try {
      await api.deleteCoachConversation(id);
      if (activeConvId === id) handleNewChat();
      await loadConversations();
      onToast('Conversation deleted.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not delete conversation.');
    }
  };

  const handleSend = async (e?: React.FormEvent): Promise<void> => {
    if (e) e.preventDefault();
    const text = draft.trim();
    if (!text || streaming) return;

    setError(null);
    setDraft('');
    const localCrisis = hasCrisisKeywords(text);
    if (localCrisis) setCrisisShown(true);

    const userMsg: CoachMessageItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      tokens: 0,
    };
    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', tokens: 0 },
    ]);

    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamCoachChat(
        text,
        activeConvId,
        {
          onDelta: (chunk, convId) => {
            if (convId && !activeConvId) setActiveConvId(convId);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m)),
            );
          },
          onDone: (meta) => {
            if (meta.conversation_id) setActiveConvId(meta.conversation_id);
            if (meta.crisis_flagged) setCrisisShown(true);
            void loadConversations();
          },
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof ApiError ? err.message : 'Could not reach the coach right now.';
        setError(msg);
        setMessages((prev) => prev.filter((m) => !(m.id === assistantId && m.content === '')));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleDeleteMemory = async (id: string): Promise<void> => {
    try {
      await api.deleteCoachMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      onToast('Memory removed.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not remove memory.');
    }
  };

  const handleWipeMemories = async (): Promise<void> => {
    if (!confirmWipe) {
      setConfirmWipe(true);
      window.setTimeout(() => setConfirmWipe(false), 3500);
      return;
    }
    setConfirmWipe(false);
    try {
      await api.clearCoachMemories();
      setMemories([]);
      onToast('All coach memories cleared.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not clear memories.');
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="space-y-6 max-w-2xl">
        <h2 className="title">Coach</h2>
        <div className="well p-6 space-y-4">
          <p className="text-sm text-mute">
            Sign in to chat with the memory-aware AI coach and manage what it remembers about your
            detox patterns. Encrypted journal notes are never sent to the coach.
          </p>
          <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm">
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="title">Coach</h2>
          <p className="lede mt-2">
            Streaming behavioral coach grounded in your saved patterns. End-to-end encrypted notes
            stay off-limits.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSection('chat')}
            className={`px-4 py-2 rounded-full text-sm font-medium border transition ${
              section === 'chat'
                ? 'border-lamp bg-surface text-ink'
                : 'border-line text-mute hover:border-faint'
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setSection('memories')}
            className={`px-4 py-2 rounded-full text-sm font-medium border transition ${
              section === 'memories'
                ? 'border-lamp bg-surface text-ink'
                : 'border-line text-mute hover:border-faint'
            }`}
          >
            Memories ({memories.length})
          </button>
        </div>
      </div>

      {section === 'chat' ? (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="well p-4 space-y-3 h-fit">
            <button type="button" onClick={handleNewChat} className="btn btn-quiet btn-sm w-full">
              New chat
            </button>
            {conversations.length === 0 ? (
              <p className="text-xs text-faint px-1">No past chats yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {conversations.map((c) => (
                  <li key={c.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleOpenConversation(c.id)}
                      className={`flex-1 text-left text-xs px-2.5 py-2 rounded-xl truncate transition ${
                        activeConvId === c.id
                          ? 'bg-ground text-ink font-semibold'
                          : 'text-mute hover:bg-ground/60'
                      }`}
                    >
                      {c.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(c.id)}
                      aria-label={`Delete ${c.title}`}
                      className="text-xs text-faint hover:text-ember-text px-1.5 py-1"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className="well p-5 flex flex-col gap-4 min-h-[380px]">
            {crisisShown && (
              <div
                role="alert"
                className="rounded-2xl border border-ember bg-ground p-4 space-y-1"
              >
                <div className="text-sm font-semibold text-ember-text">
                  Support is available right now
                </div>
                <p className="text-sm text-ink">{CRISIS_HELP_TEXT}</p>
              </div>
            )}

            <div className="flex-1 space-y-4 overflow-y-auto scroll-quiet max-h-[460px] pr-1">
              {messages.length === 0 ? (
                <div className="py-8 text-sm text-mute space-y-2">
                  <p className="text-ink font-medium">Ask about your triggers, routines, or a tough hour ahead.</p>
                  <p>
                    Example: &ldquo;Late nights keep tripping me up — give me a 5-minute plan for
                    tonight.&rdquo;
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl p-3.5 text-sm ${
                      m.role === 'user'
                        ? 'bg-ground text-ink ml-8'
                        : 'border border-line text-ink mr-4'
                    }`}
                  >
                    <div className="text-[11px] uppercase tracking-wider text-faint mb-1">
                      {m.role === 'user' ? 'You' : 'Coach'}
                    </div>
                    {m.role === 'assistant' ? (
                      m.content ? (
                        <SafeMarkdown content={m.content} />
                      ) : (
                        <span className="text-mute">Thinking…</span>
                      )
                    ) : (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    )}
                  </div>
                ))
              )}
            </div>

            {error && <p className="text-sm text-ember-text">{error}</p>}

            <form onSubmit={handleSend} className="flex gap-2 pt-2 border-t border-line">
              <label htmlFor="coachDraft" className="sr-only">
                Message coach
              </label>
              <input
                id="coachDraft"
                type="text"
                maxLength={1500}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask your coach…"
                className="field flex-1"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="btn btn-quiet btn-sm shrink-0"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="btn btn-lamp btn-sm shrink-0"
                >
                  Send
                </button>
              )}
            </form>
          </section>
        </div>
      ) : (
        <section className="well p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-ink">Stored memories</h3>
              <p className="text-xs text-mute mt-0.5">
                You control everything the coach remembers. Remove any item or wipe them all at any
                time.
              </p>
            </div>
            {memories.length > 0 && (
              <button
                type="button"
                onClick={() => void handleWipeMemories()}
                className="btn btn-quiet btn-sm text-ember-text shrink-0"
              >
                {confirmWipe ? 'Tap again to clear all' : 'Clear all'}
              </button>
            )}
          </div>

          {memories.length === 0 ? (
            <p className="text-sm text-mute">No memories saved yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {memories.map((mem) => (
                <li key={mem.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <span className="tag">{mem.source_type}</span>
                    <p className="text-sm text-ink break-words">{mem.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteMemory(mem.id)}
                    className="link-btn text-xs shrink-0"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
