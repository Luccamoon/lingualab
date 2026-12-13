'use client';

import { useEffect, useRef, useState } from 'react';
import {
  normalizePhrases,
  phraseToCard,
  splitStreamError,
  type RoleplayMessage,
  type UsefulPhrase,
} from '../../lib/speaking';
import { startSession, recordAttempt, endSession as closeSession } from '../../db/sessions';
import { createCard, fetchCards, localDayHeader, notifyUnauthorized } from '../../db/client';
import { toast } from '../../components/Toast';
import { StatCard } from '../../components/StatCard';
import { useI18n, Bi } from '../../lib/i18n';
import type { Session } from '../../types';

const SCENARIOS: { id: string; label: string }[] = [
  { id: 'tutorial-discussion', label: 'Tutorial discussion' },
  { id: 'lab-presentation', label: 'Lab presentation' },
  { id: 'ielts-speaking', label: 'IELTS speaking' },
  { id: 'custom', label: 'Custom scenario…' },
];

const DEFAULT_PERSONA = 'a Monash University tutorial tutor';

type Phase = 'setup' | 'chat' | 'extracting' | 'summary';

export function SpeakingPage() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('setup');
  const [persona, setPersona] = useState(DEFAULT_PERSONA);
  const [scenarioId, setScenarioId] = useState('tutorial-discussion');
  const [customScenario, setCustomScenario] = useState('');
  const [messages, setMessages] = useState<RoleplayMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [phrases, setPhrases] = useState<UsefulPhrase[]>([]);
  const [pushed, setPushed] = useState<Record<string, 'pushed' | 'exists'>>({});
  const turnStart = useRef(0);
  const openSession = useRef<Session | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamText]);

  // Close a role-play that is still open when the user switches tabs.
  useEffect(() => {
    return () => {
      const s = openSession.current;
      if (s) void closeSession(s.id).catch(() => {});
    };
  }, []);

  const scenario = scenarioId === 'custom' ? customScenario : scenarioId;

  /** Call the streaming roleplay endpoint and append the assistant reply. */
  async function requestReply(history: RoleplayMessage[]) {
    setStreaming(true);
    setStreamText('');
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localDayHeader() },
        body: JSON.stringify({ action: 'speaking-roleplay', persona, scenario, messages: history }),
      });
      notifyUnauthorized(res);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `Roleplay failed (${res.status}).`);
      }
      if (!res.body) throw new Error('No stream body returned.');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        setStreamText(acc);
      }
      const { content, error } = splitStreamError(acc);
      if (error) toast(error);
      if (content.trim()) {
        setMessages((prev) => [...prev, { role: 'assistant', content }]);
      }
      turnStart.current = performance.now();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Roleplay failed.');
    } finally {
      setStreaming(false);
      setStreamText('');
      inputRef.current?.focus();
    }
  }

  async function start() {
    if (scenarioId === 'custom' && !customScenario.trim()) {
      toast('Describe your custom scenario first.');
      return;
    }
    const sess = await startSession('speaking');
    openSession.current = sess;
    turnStart.current = performance.now();
    setSession(sess);
    setMessages([]);
    setPhrases([]);
    setPushed({});
    setPhase('chat');
    await requestReply([]); // partner opens the conversation in character
  }

  async function send() {
    const text = draft.trim();
    if (!text || streaming || phase !== 'chat') return;
    const history: RoleplayMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(history);
    setDraft('');
    if (session) {
      await recordAttempt(session.id, {
        cardId: 'speaking-turn',
        surface: text,
        typed: text,
        correct: true,
        revealed: false,
        skipped: false,
        charAccuracy: 1,
        targetLen: text.length,
        elapsedMs: Math.max(1, performance.now() - turnStart.current),
      }).catch(() => {});
    }
    await requestReply(history);
  }

  async function endSession() {
    if (streaming) return;
    setPhase('extracting');
    if (session) await closeSession(session.id).catch(() => {});
    openSession.current = null;
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localDayHeader() },
        body: JSON.stringify({ action: 'speaking-extract', messages }),
      });
      notifyUnauthorized(res);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Phrase extraction failed.');
      setPhrases(normalizePhrases(body));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Phrase extraction failed.');
      setPhrases([]);
    } finally {
      setPhase('summary');
    }
  }

  async function pushPhrase(p: UsefulPhrase) {
    const key = p.phrase.toLowerCase();
    try {
      const existing = await fetchCards();
      if (existing.some((c) => c.surface.toLowerCase() === key)) {
        setPushed((prev) => ({ ...prev, [key]: 'exists' }));
        return;
      }
      await createCard(phraseToCard(p));
      setPushed((prev) => ({ ...prev, [key]: 'pushed' }));
      toast('Phrase added to your wordbook.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save phrase.');
    }
  }

  async function pushAll() {
    for (const p of phrases) {
      if (!pushed[p.phrase.toLowerCase()]) await pushPhrase(p);
    }
  }

  // ---- setup ----
  if (phase === 'setup') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">{t('Speaking Tutor')}</h1>
          <p className="mt-1 text-sm text-zinc-400">
            <Bi en="Role-play a tutorial, lab presentation or IELTS test. Afterwards, get 5 phrases you should have used." />
          </p>
        </div>
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div>
            <label htmlFor="persona" className="text-sm font-semibold text-zinc-200">{t('Persona')}</label>
            <input
              id="persona"
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
            />
          </div>
          <div>
            <label htmlFor="scenario" className="text-sm font-semibold text-zinc-200">{t('Scenario')}</label>
            <select
              id="scenario"
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value)}
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500/60"
            >
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>{t(s.label)}</option>
              ))}
            </select>
            {scenarioId === 'custom' ? (
              <textarea
                value={customScenario}
                onChange={(e) => setCustomScenario(e.target.value)}
                rows={3}
                placeholder="Describe the scenario, e.g. defending my project design to a skeptical examiner…"
                className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-emerald-500/60"
              />
            ) : null}
          </div>
          <button
            onClick={() => void start()}
            className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {t('Start role-play')}
          </button>
        </div>
      </div>
    );
  }

  // ---- summary ----
  if (phase === 'extracting' || phase === 'summary') {
    const turns = messages.filter((m) => m.role === 'user').length;
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold">{t('Session complete')}</h2>
        <div className="grid grid-cols-2 gap-3">
          <StatCard label={t('Your turns')} value={turns} />
          <StatCard label={t('Phrases extracted')} value={phase === 'extracting' ? '…' : phrases.length} />
        </div>
        {phase === 'extracting' ? (
          <div role="status" aria-label="Extracting phrases" className="space-y-3">
            <span className="sr-only">Extracting useful phrases…</span>
            {[0, 1, 2].map((i) => (
              <div key={i} aria-hidden="true" className="h-14 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-zinc-200">{t('5 phrases you should have used')}</h3>
              {phrases.length > 0 ? (
                <button
                  onClick={() => void pushAll()}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  {t('Push all to wordbook')}
                </button>
              ) : null}
            </div>
            {phrases.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">No phrases extracted (check your AI configuration).</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {phrases.map((p) => {
                  const state = pushed[p.phrase.toLowerCase()];
                  return (
                    <li key={p.phrase} className="flex items-start justify-between gap-4 rounded-lg bg-zinc-950/60 p-4">
                      <div>
                        <div className="font-mono text-zinc-100">{p.phrase}</div>
                        {p.why ? <p className="mt-1 text-xs text-zinc-500">{p.why}</p> : null}
                      </div>
                      {state === 'pushed' ? (
                        <span className="shrink-0 text-xs font-semibold text-emerald-300">{t('✓ Saved')}</span>
                      ) : state === 'exists' ? (
                        <span className="shrink-0 text-xs text-zinc-500">{t('Already saved')}</span>
                      ) : (
                        <button
                          onClick={() => void pushPhrase(p)}
                          className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1 text-xs text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          {t('+ Wordbook')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {phase === 'summary' ? (
          <button
            onClick={() => setPhase('setup')}
            className="rounded-lg border border-zinc-700 px-6 py-2.5 text-sm text-zinc-200 hover:border-zinc-500"
          >
            {t('New session')}
          </button>
        ) : null}
      </div>
    );
  }

  // ---- chat ----
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">{t('Speaking Tutor')}</h1>
          <p className="text-xs text-zinc-500">{persona} · {scenarioId === 'custom' ? 'custom scenario' : SCENARIOS.find((s) => s.id === scenarioId)?.label}</p>
        </div>
        <button
          onClick={() => void endSession()}
          disabled={streaming || messages.length === 0}
          className="rounded-lg border border-amber-500/50 px-4 py-2 text-sm text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
        >
          {t('End session')}
        </button>
      </div>

      <div className="max-h-[55vh] space-y-3 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        {messages.length === 0 && !streaming ? (
          <p className="py-6 text-center text-sm text-zinc-500">Waiting for your partner to open…</p>
        ) : null}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-emerald-500/15 text-emerald-100'
                  : 'bg-zinc-800 text-zinc-100'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {streaming ? (
          <div className="flex justify-start">
            <div className="max-w-[80%] rounded-2xl bg-zinc-800 px-4 py-2.5 text-sm leading-relaxed text-zinc-100">
              {streamText || <span className="animate-pulse text-zinc-500">…</span>}
            </div>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      <div className="flex items-end gap-2">
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={2}
          disabled={streaming}
          placeholder={t('Speak your turn… (Enter to send, Shift+Enter for a new line)')}
          aria-label="Your reply"
          className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500/60 disabled:opacity-60"
        />
        <button
          onClick={() => void send()}
          disabled={streaming || !draft.trim()}
          className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('Send')}
        </button>
      </div>
    </div>
  );
}