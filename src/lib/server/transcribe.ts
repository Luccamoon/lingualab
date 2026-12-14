// Whisper transcription + optional YouTube audio extraction.
// Keys come from process.env only. YouTube needs yt-dlp + ffmpeg on the host.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface TranscribeOptions {
  /** Audio length in seconds, when the caller knows it (the browser reads it from the file). */
  duration?: number;
}

export class TranscribeError extends Error {}

/** OpenAI's multipart endpoint, or an OpenAI-compatible chat endpoint (Qwen ASR and friends). */
type Protocol = 'openai' | 'chat';

/** A chat protocol carries the audio as base64 inside JSON, so the raw file must stay small. */
const CHAT_MAX_BYTES = 7 * 1024 * 1024;
/** Qwen ASR accepts at most five minutes of audio per call. */
const CHAT_MAX_SECONDS = 5 * 60;
const OPENAI_BASE_URL = 'https://api.openai.com/v1';
const QWEN_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';

/**
 * DashScope and QwenCloud hosts authenticate with the same key the chat provider
 * already uses, so a Qwen deployment needs no separate Whisper key.
 */
function isQwenHost(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return (
      host === 'aliyuncs.com' ||
      host.endsWith('.aliyuncs.com') ||
      host.endsWith('.qwencloudapi.com') ||
      host.endsWith('.qwencloud.com')
    );
  } catch {
    return false;
  }
}

/** The dictation player needs end > start, so no segment may collapse to a zero-length window. */
const MIN_SEGMENT_SECONDS = 0.4;
/** Longer sentences are split at commas so one dictation line stays typeable. */
const MAX_SEGMENT_CHARS = 120;
/** Fallback speaking rate when the audio length is unknown: 150 words per minute. */
const WORDS_PER_SECOND = 2.5;

interface WhisperConfig {
  protocol: Protocol;
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface WhisperVerbose {
  segments?: { start: number; end: number; text: string }[];
  text?: string;
}

function whisperConfig(): WhisperConfig {
  // An explicit WHISPER_* setting always wins. Only a Qwen deployment with no transcription
  // configuration at all falls back to Qwen ASR: someone who set just a WHISPER_API_KEY
  // meant the historical OpenAI endpoint and must keep getting it.
  const qwenDefaults =
    (process.env.AI_PROVIDER ?? '').trim().toLowerCase() === 'qwen' &&
    !process.env.WHISPER_BASE_URL &&
    !process.env.WHISPER_API_KEY;
  const protocol: Protocol =
    (process.env.WHISPER_PROTOCOL ?? (qwenDefaults ? 'chat' : 'openai')).trim().toLowerCase() === 'chat'
      ? 'chat'
      : 'openai';
  const baseUrl = (
    process.env.WHISPER_BASE_URL ??
    (qwenDefaults ? process.env.QWEN_BASE_URL || QWEN_BASE_URL : OPENAI_BASE_URL)
  ).replace(/\/+$/, '');
  // The key follows the endpoint, never the chat provider: a Qwen key sent to
  // api.openai.com would only fail, and vice versa.
  const apiKey =
    process.env.WHISPER_API_KEY ||
    (isQwenHost(baseUrl) ? process.env.QWEN_API_KEY : '') ||
    process.env.OPENAI_API_KEY ||
    '';
  // A local server needs no key; anything reachable from the internet must be authenticated.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(baseUrl);
  if (!apiKey && !local) {
    throw new TranscribeError(
      'No Whisper key. Set WHISPER_API_KEY (or QWEN_API_KEY for a DashScope endpoint, or OPENAI_API_KEY) in .env.',
    );
  }
  const model = process.env.WHISPER_MODEL ?? (protocol === 'chat' ? 'qwen3-asr-flash' : 'whisper-1');
  return { protocol, apiKey, baseUrl, model };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Split a transcript into sentence-sized pieces, breaking long sentences at commas. */
function splitSentences(text: string): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((piece) => piece.trim())
    .filter(Boolean);

  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= MAX_SEGMENT_CHARS) {
      out.push(sentence);
      continue;
    }
    let current = '';
    for (const clause of sentence.split(/(?<=,)\s+/).map((c) => c.trim()).filter(Boolean)) {
      const merged = current ? `${current} ${clause}` : clause;
      if (current && merged.length > MAX_SEGMENT_CHARS) {
        out.push(current);
        current = clause;
      } else {
        current = merged;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/**
 * Build playable segments from a transcript that carries no timestamps.
 *
 * Providers that only return plain text used to end up as one `{start: 0, end: 0}`
 * segment, which the player cannot replay (it needs end > start), so dictation
 * silently fell back to speech synthesis. Time is spread over the sentences in
 * proportion to their length, over the real audio length when the caller knows it.
 */
export function synthesizeSegments(text: string, duration?: number): TranscriptSegment[] {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return [];

  const weights = sentences.map((sentence) => Math.max(sentence.length, 1));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const total =
    duration && Number.isFinite(duration) && duration > 0 ? duration : Math.max(1, words / WORDS_PER_SECOND);

  let cursor = 0;
  return sentences.map((sentence, index) => {
    const share = (weights[index] / totalWeight) * total;
    const start = round3(cursor);
    // A floor keeps every window replayable; the timeline may then run slightly past
    // the audio, which only means the last segment plays to the end of the file.
    const end = round3(Math.max(cursor + share, start + MIN_SEGMENT_SECONDS));
    cursor = end;
    return { start, end, text: sentence };
  });
}

/** Guarantee a replayable window for provider-supplied segments too. */
function withPlayableWindows(segments: TranscriptSegment[]): TranscriptSegment[] {
  return segments.map((segment) => {
    const start = round3(Math.max(0, segment.start));
    const end = round3(Math.max(segment.end, start + MIN_SEGMENT_SECONDS));
    return { start, end, text: segment.text };
  });
}

function toSegments(raw: WhisperVerbose, duration?: number): TranscriptSegment[] {
  const fromProvider = (raw.segments ?? [])
    .map((segment) => ({ start: segment.start, end: segment.end, text: segment.text.trim() }))
    .filter((segment) => segment.text.length > 0);
  const segments =
    fromProvider.length > 0 ? withPlayableWindows(fromProvider) : synthesizeSegments(raw.text ?? '', duration);
  if (segments.length === 0) throw new TranscribeError('Whisper returned no transcript.');
  return segments;
}

async function readError(res: Response): Promise<never> {
  const text = await res.text().catch(() => '');
  throw new TranscribeError(`Whisper API error ${res.status}: ${text.slice(0, 300)}`);
}

async function openaiTranscribe(
  cfg: WhisperConfig,
  audio: Buffer,
  filename: string,
  mime: string,
): Promise<WhisperVerbose> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), filename);
  form.append('model', cfg.model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
      body: form,
    });
  } catch (err) {
    throw new TranscribeError(`Cannot reach Whisper host: ${String(err)}`);
  }
  if (!res.ok) await readError(res);
  return (await res.json()) as WhisperVerbose;
}

async function chatTranscribe(cfg: WhisperConfig, audio: Buffer, mime: string): Promise<WhisperVerbose> {
  if (audio.byteLength > CHAT_MAX_BYTES) {
    throw new TranscribeError(
      `Audio is too large for the chat transcription protocol (max ${CHAT_MAX_BYTES / 1024 / 1024} MB).`,
    );
  }
  const dataUri = `data:${mime};base64,${audio.toString('base64')}`;
  const body = JSON.stringify({
    model: cfg.model,
    messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: dataUri } }] }],
    stream: false,
    asr_options: { enable_itn: false },
  });

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body,
    });
  } catch (err) {
    throw new TranscribeError(`Cannot reach Whisper host: ${String(err)}`);
  }
  if (!res.ok) await readError(res);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  return { text: typeof content === 'string' ? content : undefined };
}

/** Send an audio buffer to the configured provider and return timestamped segments. */
export async function transcribeBuffer(
  audio: Buffer,
  filename: string,
  mime: string,
  opts: TranscribeOptions = {},
): Promise<TranscriptSegment[]> {
  const cfg = whisperConfig();
  // Refuse before the paid call: the provider would reject a longer file anyway.
  if (cfg.protocol === 'chat' && typeof opts.duration === 'number' && opts.duration > CHAT_MAX_SECONDS) {
    throw new TranscribeError(
      `Audio is too long for the chat transcription protocol (max ${CHAT_MAX_SECONDS / 60} minutes).`,
    );
  }
  const raw =
    cfg.protocol === 'chat'
      ? await chatTranscribe(cfg, audio, mime)
      : await openaiTranscribe(cfg, audio, filename, mime);
  return toSegments(raw, opts.duration);
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += String(d)));
    child.on('error', (err) => reject(new TranscribeError(`Failed to start ${cmd}: ${err.message}`)));
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new TranscribeError(`${cmd} exited ${code}: ${stderr.slice(0, 300)}`)),
    );
  });
}

let youtubeTools: Promise<boolean> | null = null;

/**
 * Whether yt-dlp and ffmpeg can be started. The dictation page asks before it
 * offers the YouTube box, so a machine without them shows a plain explanation
 * instead of a request that fails deep inside the download step.
 *
 * The answer is cached for the life of the process: installing the tools needs a
 * server restart either way, and re-probing would spawn two processes on every
 * page load.
 */
export function youtubeToolsAvailable(): Promise<boolean> {
  youtubeTools ??= Promise.all([run('yt-dlp', ['--version']), run('ffmpeg', ['-version'])])
    .then(() => true)
    .catch(() => false);
  return youtubeTools;
}

/**
 * Download YouTube audio with yt-dlp, then transcribe.
 * Requires yt-dlp + ffmpeg installed; throws a clear error otherwise.
 */
export async function transcribeYouTube(url: string): Promise<TranscriptSegment[]> {
  if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
    throw new TranscribeError('Not a valid YouTube URL.');
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'lingualab-yt-'));
  try {
    try {
      await run('yt-dlp', [
        '-x',
        '--audio-format', 'mp3',
        '--audio-quality', '5',
        '-o', path.join(dir, 'audio.%(ext)s'),
        '--no-playlist',
        url,
      ]);
    } catch (err) {
      throw new TranscribeError(
        `YouTube extraction failed (need yt-dlp + ffmpeg on PATH): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const files = await readdir(dir);
    const audioFile = files.find((f) => /\.(mp3|m4a|webm|opus|wav)$/i.test(f));
    if (!audioFile) throw new TranscribeError('yt-dlp produced no audio file.');
    const buffer = await readFile(path.join(dir, audioFile));
    const ext = path.extname(audioFile).slice(1);
    return await transcribeBuffer(buffer, audioFile, `audio/${ext === 'mp3' ? 'mpeg' : ext}`);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
