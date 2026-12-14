'use client';

import { useEffect, useRef, useState } from 'react';
import { useDictation } from './useDictation';
import { useSegmentPlayer } from './useSegmentPlayer';
import { StatCard } from '../../components/StatCard';
import { Skeleton } from '../../components/Skeleton';
import { EmptyState } from '../../components/EmptyState';
import { toast } from '../../components/Toast';
import { renameLectureApi, deleteLectureApi, localDayHeader, notifyUnauthorized } from '../../db/client';
import { useI18n, Bi } from '../../lib/i18n';
import type { Lecture } from '../../types';

export function DictationPage() {
  const { t } = useI18n();
  const d = useDictation();

  if (d.loading) return <Skeleton rows={4} label="Loading dictation" />;

  if (!d.lecture) {
    return <LectureList lectures={d.lectures} error={d.error} onSelect={d.selectLecture} onChanged={d.refreshLectures} />;
  }

  if (d.finished) {
    const avg = d.results.length
      ? Math.round((d.results.reduce((s, r) => s + r.accuracy, 0) / d.results.length) * 100)
      : 0;
    const totalMissed = d.results.reduce((s, r) => s + r.missed, 0);
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold">{t('Dictation complete')}</h2>
        <div className="grid grid-cols-3 gap-3">
          <StatCard label={t('Segments')} value={d.results.length} />
          <StatCard label={t('Avg accuracy')} value={`${avg}%`} />
          <StatCard label={t('Words to wordbook')} value={totalMissed} />
        </div>
        <button
          onClick={d.backToList}
          className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          {t('Back to lectures')}
        </button>
      </div>
    );
  }

  return <DictationRunner d={d} />;
}

function LectureList({
  lectures,
  error,
  onSelect,
  onChanged,
}: {
  lectures: Lecture[];
  error: string | null;
  onSelect: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('Lecture Dictation')}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          <Bi en="Transcribe a lecture, then type each sentence. Missed words go to your wordbook with the original sentence." />
        </p>
      </div>
      <TranscribeForm onDone={() => window.location.reload()} />
      {error ? <p className="text-sm text-rose-400">{t(error)}</p> : null}
      {lectures.length === 0 ? (
        <EmptyState
          title={t('No lectures yet')}
          hint={t('Upload an audio file or paste a YouTube link above to create your first dictation lecture.')}
        />
      ) : (
        <div className="space-y-2">
          {lectures.map((l) => (
            <LectureRow key={l.id} lecture={l} onSelect={onSelect} onChanged={onChanged} />
          ))}
        </div>
      )}
    </div>
  );
}

function LectureRow({
  lecture,
  onSelect,
  onChanged,
}: {
  lecture: Lecture;
  onSelect: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(lecture.title);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function saveTitle() {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await renameLectureApi(lecture.id, title);
      setEditing(false);
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Rename failed.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteLectureApi(lecture.id);
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed.');
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      <div className="flex items-center gap-3">
        {editing ? (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveTitle();
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label="Lecture title"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm outline-none focus:border-emerald-500/60"
          />
        ) : (
          <button onClick={() => onSelect(lecture.id)} className="flex-1 text-left text-zinc-100 hover:text-emerald-300">
            {lecture.title}
          </button>
        )}
        <span className="font-mono text-xs text-zinc-500">{lecture.transcript.length} {t('segments')}</span>
        {editing ? (
          <>
            <button onClick={() => void saveTitle()} disabled={busy} className="text-xs font-semibold text-emerald-300 hover:text-emerald-200">
              {t('Save')}
            </button>
            <button onClick={() => setEditing(false)} className="text-xs text-zinc-400 hover:text-zinc-200">
              {t('Cancel')}
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                setTitle(lecture.title);
                setEditing(true);
              }}
              aria-label={`Rename ${lecture.title}`}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              {t('Rename')}
            </button>
            <button
              onClick={() => setConfirming(true)}
              aria-label={`Delete ${lecture.title}`}
              className="text-xs text-zinc-500 hover:text-rose-400"
            >
              {t('Delete')}
            </button>
          </>
        )}
      </div>
      {confirming ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2">
          <span className="text-xs text-rose-200">
            Delete “{lecture.title}” and its {lecture.transcript.length} segments{lecture.audioUrl ? ' and stored audio' : ''}? This cannot be undone.
          </span>
          <span className="flex gap-2">
            <button onClick={() => void remove()} disabled={busy} className="rounded-lg bg-rose-500 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-rose-400 disabled:opacity-50">
              {busy ? 'Deleting…' : t('Delete')}
            </button>
            <button onClick={() => setConfirming(false)} className="rounded-lg border border-zinc-700 px-3 py-1 text-xs text-zinc-200">
              {t('Cancel')}
            </button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Read the audio length in the browser. The server needs it to lay out a timeline
 * when the transcription provider answers with plain text and no timestamps.
 */
async function readAudioDuration(file: File): Promise<number | undefined> {
  const url = URL.createObjectURL(file);
  try {
    const seconds = await new Promise<number>((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => reject(new Error('could not read audio metadata'));
      audio.src = url;
    });
    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  } catch {
    // An unknown length is fine: the server falls back to an estimate.
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function TranscribeForm({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // null while the probe is in flight; false once we know yt-dlp or ffmpeg is missing.
  const [youtubeReady, setYoutubeReady] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/transcribe')
      .then((res) => (res.ok ? (res.json() as Promise<{ youtube?: boolean }>) : null))
      .then((body) => {
        if (active) setYoutubeReady(Boolean(body?.youtube));
      })
      .catch(() => {
        if (active) setYoutubeReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitYouTube() {
    if (!url.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localDayHeader() },
        body: JSON.stringify({ url, title: title || undefined }),
      });
      notifyUnauthorized(res);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'transcription failed');
      setMessage('Transcribed. Reloading…');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitFile(file: File) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', title || file.name);
      const duration = await readAudioDuration(file);
      if (duration) form.append('duration', String(duration));
      const res = await fetch('/api/transcribe', { method: 'POST', headers: localDayHeader(), body: form });
      notifyUnauthorized(res);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'transcription failed');
      setMessage('Transcribed. Reloading…');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <h2 className="text-sm font-semibold text-zinc-200">{t('Add a lecture')}</h2>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('Title (optional)')}
        className="mt-3 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={t('YouTube URL')}
          disabled={youtubeReady === false}
          className="min-w-[16rem] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60 disabled:opacity-40"
        />
        <button
          onClick={() => void submitYouTube()}
          disabled={busy || !url.trim() || youtubeReady === false}
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
        >
          {busy ? t('Working…') : t('Transcribe URL')}
        </button>
        <label className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-500/50">
          {t('Upload audio')}
          <input
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void submitFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      {error ? <p className="mt-3 text-sm text-rose-400">{t(error)}</p> : null}
      {youtubeReady === false ? (
        <p className="mt-2 text-xs text-amber-300">
          {t(
            'YouTube transcription is unavailable here: install yt-dlp and ffmpeg, then restart the server.',
          )}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-zinc-600">
        {t('Needs a Whisper key in .env. YouTube also needs yt-dlp + ffmpeg installed.')}
      </p>
    </div>
  );
}

function DictationRunner({ d }: { d: ReturnType<typeof useDictation> }) {
  const { t } = useI18n();
  const seg = d.segment!;
  const player = useSegmentPlayer(d.lecture?.audioUrl);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [d.index]);

  // Hotkeys: Ctrl+Enter check/next, R replay segment.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (d.checked) void d.next();
        else void d.check();
      } else if (e.altKey && e.code === 'KeyR') {
        // Alt+R replays anywhere; plain R only when the textarea is not focused.
        e.preventDefault();
        player.playSegment(seg.start, seg.end, seg.text);
      } else if ((e.key === 'r' || e.key === 'R') && document.activeElement !== inputRef.current) {
        e.preventDefault();
        player.playSegment(seg.start, seg.end, seg.text);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d, player, seg]);

  const total = d.lecture!.transcript.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <button onClick={d.backToList} className="text-sm text-zinc-400 hover:text-zinc-200">
          {t('← Lectures')}
        </button>
        <span className="font-mono text-sm text-zinc-400">
          {d.index + 1} / {total}
        </span>
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => player.playSegment(seg.start, seg.end, seg.text)}
            className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {player.playing ? t('Playing…') : t('▶ Play segment (Alt+R)')}
          </button>
          <label className="flex items-center gap-2 text-sm text-zinc-400">
            {t('Speed')}
            <select
              value={player.rate}
              onChange={(e) => player.setRate(Number(e.target.value))}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none"
            >
              {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </label>
        </div>

        {player.hasAudio ? null : (
          <p className="mt-4 text-center text-xs text-amber-300">
            {t('The original audio is unavailable, so your browser reads this sentence aloud instead.')}
          </p>
        )}

        <textarea
          ref={inputRef}
          value={d.typed}
          onChange={(e) => d.setTyped(e.target.value)}
          disabled={d.checked}
          rows={3}
          placeholder={t('Type what you hear, then Ctrl+Enter to check')}
          className="mt-6 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 font-mono text-lg text-zinc-100 outline-none placeholder:font-sans placeholder:text-sm placeholder:text-zinc-600 focus:border-emerald-500/60 disabled:opacity-70"
        />

        {d.checked ? (
          <div className="mt-5 space-y-4">
            <DiffView diff={d.diff} />
            <div className="rounded-lg bg-zinc-950/60 p-3 text-sm text-zinc-300">
              <span className="text-zinc-500">{t('Transcript: ')}</span>
              {seg.text}
            </div>
            <div className="flex justify-center">
              <button
                onClick={() => void d.next()}
                className="rounded-lg bg-emerald-500 px-8 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                {d.index + 1 >= total ? t('Finish') : t('Next sentence')} (Ctrl+Enter)
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex justify-center">
            <button
              onClick={() => void d.check()}
              className="rounded-lg border border-zinc-700 px-8 py-2.5 text-sm text-zinc-200 hover:border-emerald-500/50"
            >
              {t('Check (Ctrl+Enter)')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function DiffView({ diff }: { diff: import('../../lib/diff').DiffToken[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg bg-zinc-950/60 p-3 font-mono text-base leading-relaxed">
      {diff.map((t, i) => {
        if (t.op === 'equal') {
          return (
            <span key={i} className="text-emerald-300">
              {t.typed}
            </span>
          );
        }
        if (t.op === 'wrong') {
          return (
            <span key={i} className="rounded bg-rose-500/15 px-1 text-rose-300 line-through">
              {t.typed}
            </span>
          );
        }
        if (t.op === 'extra') {
          return (
            <span key={i} className="rounded bg-amber-500/15 px-1 text-amber-300 line-through">
              {t.typed}
            </span>
          );
        }
        return (
          <span key={i} className="rounded bg-sky-500/15 px-1 text-sky-300">
            {t.expected}
          </span>
        );
      })}
    </div>
  );
}