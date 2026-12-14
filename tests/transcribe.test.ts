import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));

vi.mock('node:child_process', () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

import { TranscribeError, synthesizeSegments, transcribeBuffer } from '../src/lib/server/transcribe';

const fetchMock = vi.fn();

const ENV_KEYS = [
  'WHISPER_PROTOCOL',
  'WHISPER_BASE_URL',
  'WHISPER_API_KEY',
  'WHISPER_MODEL',
  'OPENAI_API_KEY',
  'AI_PROVIDER',
  'QWEN_API_KEY',
  'QWEN_BASE_URL',
] as const;

/** A child process that reports one outcome, the way `run()` expects to see it. */
function fakeChild(outcome: { code?: number; error?: Error }) {
  return {
    stderr: { on: () => {} },
    on(event: string, cb: (arg: unknown) => void) {
      if (event === 'close' && !outcome.error) queueMicrotask(() => cb(outcome.code ?? 0));
      if (event === 'error' && outcome.error) queueMicrotask(() => cb(outcome.error));
      return this;
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function lastCall(): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, init };
}

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  fetchMock.mockReset();
  vi.stubGlobal('fetch', (...args: unknown[]) => fetchMock(...args));
  process.env.WHISPER_BASE_URL = 'https://api.example.com/v1';
  process.env.WHISPER_API_KEY = 'test-key';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('synthesizeSegments', () => {
  it('spreads a timestamp-free transcript over the real audio length', () => {
    const segments = synthesizeSegments('The algorithm analyzes the data. It returns a result.', 10);
    expect(segments).toHaveLength(2);
    expect(segments[0].start).toBe(0);
    expect(segments[1].end).toBeCloseTo(10, 2);
    expect(segments.map((s) => s.text)).toEqual([
      'The algorithm analyzes the data.',
      'It returns a result.',
    ]);
  });

  it('never produces a window the player cannot replay', () => {
    for (const duration of [0.2, 1, 5.7, 600]) {
      for (const segment of synthesizeSegments('One. Two. Three. Four. Five.', duration)) {
        expect(segment.end, `duration ${duration}`).toBeGreaterThan(segment.start);
      }
    }
  });

  it('estimates the length when the caller does not know it', () => {
    const segments = synthesizeSegments('one two three four five six seven eight nine ten');
    expect(segments).toHaveLength(1);
    expect(segments[0].end).toBeGreaterThan(0);
  });

  it('breaks a long sentence at commas so one line stays typeable', () => {
    const long = `${'alpha beta gamma delta, '.repeat(12)}end.`;
    const segments = synthesizeSegments(long, 30);
    expect(segments.length).toBeGreaterThan(1);
    for (const segment of segments) expect(segment.end).toBeGreaterThan(segment.start);
  });

  it('returns nothing for an empty transcript', () => {
    expect(synthesizeSegments('   ')).toEqual([]);
  });
});

describe('transcribeBuffer with the OpenAI protocol', () => {
  it('keeps provider timestamps when the provider sends them', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ segments: [{ start: 0, end: 1.5, text: ' hello ' }] }),
    );
    const segments = await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg');
    expect(segments).toEqual([{ start: 0, end: 1.5, text: 'hello' }]);
    const { url, init } = lastCall();
    expect(url).toBe('https://api.example.com/v1/audio/transcriptions');
    expect(init.headers).toEqual({ Authorization: 'Bearer test-key' });
  });

  it('builds a playable timeline when the provider answers with plain text', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ text: 'The algorithm analyzes the data. It returns a result.' }),
    );
    const segments = await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg', {
      duration: 5.7,
    });
    expect(segments).toHaveLength(2);
    for (const segment of segments) expect(segment.end).toBeGreaterThan(segment.start);
    expect(segments[1].end).toBeCloseTo(5.7, 2);
  });

  it('widens a zero-length provider segment so it can still be replayed', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ segments: [{ start: 2, end: 2, text: 'hi' }] }));
    const segments = await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg');
    expect(segments[0].end).toBeGreaterThan(segments[0].start);
  });

  it('refuses an empty transcript', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ text: '   ' }));
    await expect(transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg')).rejects.toBeInstanceOf(
      TranscribeError,
    );
  });

  it('refuses to call a remote host without a key', async () => {
    delete process.env.WHISPER_API_KEY;
    await expect(transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg')).rejects.toBeInstanceOf(
      TranscribeError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows a local server without a key', async () => {
    delete process.env.WHISPER_API_KEY;
    process.env.WHISPER_BASE_URL = 'http://127.0.0.1:8000/v1';
    fetchMock.mockResolvedValue(jsonResponse({ text: 'Local transcript.' }));
    const segments = await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg');
    expect(segments).toHaveLength(1);
    expect(lastCall().init.headers).toEqual({});
  });
});

describe('transcribeBuffer with the chat protocol', () => {
  beforeEach(() => {
    process.env.WHISPER_PROTOCOL = 'chat';
  });

  it('posts the audio as a data URI to the chat endpoint and builds segments', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: 'Hello there. Second line.' } }] }),
    );
    const segments = await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg', {
      duration: 4,
    });
    const { url, init } = lastCall();
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    const body = JSON.parse(init.body as string) as {
      model: string;
      messages: { content: { type: string; input_audio: { data: string } }[] }[];
    };
    expect(body.messages[0].content[0].type).toBe('input_audio');
    expect(body.messages[0].content[0].input_audio.data).toBe('data:audio/mpeg;base64,YWJj');
    expect(segments).toHaveLength(2);
    for (const segment of segments) expect(segment.end).toBeGreaterThan(segment.start);
  });

  it('defaults to the Qwen ASR model when none is configured', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hi.' } }] }));
    await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg');
    const body = JSON.parse(lastCall().init.body as string) as { model: string };
    expect(body.model).toBe('qwen3-asr-flash');
  });

  it('refuses audio too large to inline as base64', async () => {
    await expect(
      transcribeBuffer(Buffer.alloc(8 * 1024 * 1024), 'a.mp3', 'audio/mpeg'),
    ).rejects.toBeInstanceOf(TranscribeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
describe('chat protocol length limit', () => {
  beforeEach(() => {
    process.env.WHISPER_PROTOCOL = 'chat';
  });

  it('refuses audio longer than Qwen ASR accepts', async () => {
    await expect(
      transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg', { duration: 301 }),
    ).rejects.toBeInstanceOf(TranscribeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still sends audio exactly at the limit', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hi.' } }] }));
    await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg', { duration: 300 });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('cannot gate audio whose length the caller does not know', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hi.' } }] }));
    await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('leaves the OpenAI protocol unlimited', async () => {
    delete process.env.WHISPER_PROTOCOL;
    fetchMock.mockResolvedValue(jsonResponse({ text: 'A long lecture.' }));
    const segments = await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg', {
      duration: 3600,
    });
    expect(segments.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe('a Qwen deployment gets Qwen ASR without any Whisper setting', () => {
  beforeEach(() => {
    delete process.env.WHISPER_BASE_URL;
    delete process.env.WHISPER_API_KEY;
    process.env.AI_PROVIDER = 'qwen';
    process.env.QWEN_API_KEY = 'qwen-key';
  });

  it('posts to the DashScope chat endpoint with the Qwen key', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hello there.' } }] }));
    const segments = await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg', { duration: 3 });
    const { url, init } = lastCall();
    expect(url).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer qwen-key');
    expect(segments).toHaveLength(1);
  });

  it('follows QWEN_BASE_URL when the deployment uses a workspace domain', async () => {
    process.env.QWEN_BASE_URL = 'https://example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hi.' } }] }));
    await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg');
    expect(lastCall().url).toBe(
      'https://example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
    );
  });

  it('keeps the OpenAI endpoint when only a Whisper key is configured', async () => {
    process.env.WHISPER_API_KEY = 'openai-whisper-key';
    fetchMock.mockResolvedValue(jsonResponse({ text: 'Hello.' }));
    await transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg');
    expect(lastCall().url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect((lastCall().init.headers as Record<string, string>).Authorization).toBe(
      'Bearer openai-whisper-key',
    );
  });

  it('uses the Qwen key for an explicitly configured DashScope endpoint', async () => {
    process.env.WHISPER_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    process.env.WHISPER_PROTOCOL = 'chat';
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Hi.' } }] }));
    await transcribeBuffer(Buffer.from('abc'), 'a.mp3', 'audio/mpeg');
    expect((lastCall().init.headers as Record<string, string>).Authorization).toBe('Bearer qwen-key');
  });

  it('never sends the Qwen key to an explicit non-Qwen endpoint', async () => {
    process.env.WHISPER_BASE_URL = 'https://api.openai.com/v1';
    process.env.WHISPER_PROTOCOL = 'openai';
    await expect(transcribeBuffer(Buffer.from('x'), 'a.mp3', 'audio/mpeg')).rejects.toBeInstanceOf(
      TranscribeError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
describe('youtubeToolsAvailable', () => {
  let youtubeToolsAvailable: () => Promise<boolean>;

  beforeEach(async () => {
    // The answer is cached per module instance, so every case needs a fresh one.
    vi.resetModules();
    spawnMock.mockReset();
    ({ youtubeToolsAvailable } = await import('../src/lib/server/transcribe'));
  });

  it('reports true when both tools start', async () => {
    spawnMock.mockImplementation(() => fakeChild({ code: 0 }));
    await expect(youtubeToolsAvailable()).resolves.toBe(true);
    expect(spawnMock.mock.calls.map((call) => call[0])).toEqual(['yt-dlp', 'ffmpeg']);
  });

  it('reports false when a tool cannot be started', async () => {
    spawnMock.mockImplementation(() => fakeChild({ error: new Error('spawn ENOENT') }));
    await expect(youtubeToolsAvailable()).resolves.toBe(false);
  });

  it('reports false when a tool exits non-zero', async () => {
    spawnMock.mockImplementation(() => fakeChild({ code: 1 }));
    await expect(youtubeToolsAvailable()).resolves.toBe(false);
  });

  it('probes once per process instead of on every page load', async () => {
    spawnMock.mockImplementation(() => fakeChild({ code: 0 }));
    await youtubeToolsAvailable();
    await youtubeToolsAvailable();
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });
});


