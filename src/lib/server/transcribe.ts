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

export class TranscribeError extends Error {}

function whisperConfig() {
  const apiKey = process.env.WHISPER_API_KEY || process.env.OPENAI_API_KEY || '';
  if (!apiKey) {
    throw new TranscribeError('No Whisper key. Set WHISPER_API_KEY or OPENAI_API_KEY in .env.');
  }
  return {
    apiKey,
    baseUrl: process.env.WHISPER_BASE_URL ?? 'https://api.openai.com/v1',
    model: process.env.WHISPER_MODEL ?? 'whisper-1',
  };
}

interface WhisperVerbose {
  segments?: { start: number; end: number; text: string }[];
  text?: string;
}

/** Send an audio buffer to Whisper and return timestamped segments. */
export async function transcribeBuffer(
  audio: Buffer,
  filename: string,
  mime: string,
): Promise<TranscriptSegment[]> {
  const cfg = whisperConfig();
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), filename);
  form.append('model', cfg.model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
    });
  } catch (err) {
    throw new TranscribeError(`Cannot reach Whisper host: ${String(err)}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new TranscribeError(`Whisper API error ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as WhisperVerbose;
  if (data.segments && data.segments.length > 0) {
    return data.segments.map((s) => ({ start: s.start, end: s.end, text: s.text.trim() }));
  }
  if (data.text) return [{ start: 0, end: 0, text: data.text.trim() }];
  throw new TranscribeError('Whisper returned no transcript.');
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