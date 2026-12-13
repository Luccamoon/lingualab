// Provider abstraction: OpenAI / Qwen (DashScope compatible mode) / local Ollama.
// All three speak the OpenAI chat-completions wire format, so one HTTP
// implementation serves them; swapping providers is pure configuration.
// Keys are read from process.env ONLY — never from the client or the repo.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  temperature?: number;
  json?: boolean; // request a JSON object response when supported
}

export interface AiProvider {
  readonly name: string;
  /** Resolves with the full assistant text. */
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<string>;
  /** Yields assistant text deltas as they arrive. */
  stream(messages: ChatMessage[], opts?: ChatOptions): AsyncGenerator<string>;
}

export class ProviderConfigError extends Error {}

interface ProviderConfig {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsJsonMode: boolean;
}

function resolveConfig(): ProviderConfig {
  const provider = (process.env.AI_PROVIDER ?? 'openai').toLowerCase();
  switch (provider) {
    case 'openai': {
      const apiKey = process.env.OPENAI_API_KEY ?? '';
      if (!apiKey) throw new ProviderConfigError('OPENAI_API_KEY is not set. Add it to .env.');
      return {
        name: 'openai',
        baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
        apiKey,
        model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
        supportsJsonMode: true,
      };
    }
    case 'qwen': {
      const apiKey = process.env.QWEN_API_KEY ?? '';
      if (!apiKey) throw new ProviderConfigError('QWEN_API_KEY is not set. Add it to .env.');
      return {
        name: 'qwen',
        baseUrl: process.env.QWEN_BASE_URL ?? 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey,
        model: process.env.QWEN_MODEL ?? 'qwen-plus',
        supportsJsonMode: true,
      };
    }
    case 'ollama': {
      return {
        name: 'ollama',
        baseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1',
        apiKey: 'ollama', // local server ignores the key
        model: process.env.OLLAMA_MODEL ?? 'llama3.1',
        supportsJsonMode: false,
      };
    }
    default:
      throw new ProviderConfigError(`Unknown AI_PROVIDER "${provider}". Use openai | qwen | ollama.`);
  }
}

export function getProvider(): AiProvider {
  const cfg = resolveConfig();

  function body(messages: ChatMessage[], opts: ChatOptions, stream: boolean) {
    const payload: Record<string, unknown> = {
      model: cfg.model,
      messages,
      stream,
      temperature: opts.temperature ?? 0.4,
    };
    if (opts.json && cfg.supportsJsonMode) payload.response_format = { type: 'json_object' };
    return JSON.stringify(payload);
  }

  async function request(messages: ChatMessage[], opts: ChatOptions, stream: boolean): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: body(messages, opts, stream),
      });
    } catch (err) {
      throw new ProviderConfigError(
        `Cannot reach ${cfg.name} at ${cfg.baseUrl}. ${cfg.name === 'ollama' ? 'Is `ollama serve` running?' : 'Check network/base URL.'} (${String(err)})`,
      );
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`${cfg.name} API error ${res.status}: ${text.slice(0, 300)}`);
    }
    return res;
  }

  return {
    name: cfg.name,

    async chat(messages, opts = {}) {
      const res = await request(messages, opts, false);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error(`${cfg.name} returned an empty response.`);
      return content;
    },

    async *stream(messages, opts = {}) {
      const res = await request(messages, opts, true);
      if (!res.body) throw new Error(`${cfg.name} returned no stream body.`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') return;
          try {
            const parsed = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] };
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) yield delta;
          } catch {
            // ignore malformed keep-alive chunks
          }
        }
      }
    },
  };
}

/** Extract a JSON object from a model reply (tolerates code fences / prose). */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model did not return a JSON object.');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as T;
}