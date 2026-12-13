import { NextRequest, NextResponse } from 'next/server';
import { authOr401 } from '@/lib/server/http';
import { consumeQuota, resolveDay } from '@/lib/server/quota';
import { getProvider, extractJson, ProviderConfigError, type ChatMessage } from '@/lib/server/provider';
import {
  READING_ANNOTATE_SYSTEM,
  SPEAKING_ROLEPLAY_SYSTEM,
  SPEAKING_SCENARIOS,
  SPEAKING_EXTRACT_SYSTEM,
  WRITING_COACH_SYSTEM,
  fillTemplate,
} from '@/lib/prompts';

export const runtime = 'nodejs';
export const maxDuration = 120;

type Action = 'reading-annotate' | 'speaking-roleplay' | 'writing-coach' | 'speaking-extract';

function configError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ error: message }, { status: 503 });
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const body = (await req.json()) as {
    action: Action;
    text?: string;
    scenario?: string;
    persona?: string;
    messages?: ChatMessage[];
  };

  // Nothing may cost allowance until the request is known to be well-formed and
  // the provider is configured: a 400 or a 503 must leave the counter untouched.
  const KNOWN_ACTIONS: Action[] = ['reading-annotate', 'speaking-roleplay', 'writing-coach', 'speaking-extract'];
  if (!KNOWN_ACTIONS.includes(body.action)) {
    return NextResponse.json({ error: `unknown action: ${String(body.action)}` }, { status: 400 });
  }
  if ((body.action === 'reading-annotate' || body.action === 'writing-coach') && !body.text?.trim()) {
    return NextResponse.json({ error: 'text required' }, { status: 400 });
  }
  if (body.action === 'speaking-extract' && !body.messages?.length) {
    return NextResponse.json({ error: 'messages required' }, { status: 400 });
  }

  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return configError(err);
  }

  // Charge last, immediately before the paid call: a provider error must not give
  // the caller a free retry. A counter failure (e.g. a locked database) must still
  // answer with JSON, since the client always parses the body.
  let quota;
  try {
    quota = await consumeQuota(auth.id, 'ai', resolveDay(req.headers.get('x-lingualab-day')));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: `Daily AI limit reached (${quota.limit} per day). Try again tomorrow.`,
        remaining: 0,
        limit: quota.limit,
      },
      { status: 429 },
    );
  }

  try {
    switch (body.action) {
      case 'reading-annotate': {
        if (!body.text?.trim()) return NextResponse.json({ error: 'text required' }, { status: 400 });
        const reply = await provider.chat(
          [
            { role: 'system', content: READING_ANNOTATE_SYSTEM },
            { role: 'user', content: body.text },
          ],
          { json: true, temperature: 0.2 },
        );
        return NextResponse.json(extractJson(reply));
      }

      case 'writing-coach': {
        if (!body.text?.trim()) return NextResponse.json({ error: 'text required' }, { status: 400 });
        const reply = await provider.chat(
          [
            { role: 'system', content: WRITING_COACH_SYSTEM },
            { role: 'user', content: body.text },
          ],
          { json: true, temperature: 0.3 },
        );
        return NextResponse.json(extractJson(reply));
      }

      case 'speaking-extract': {
        if (!body.messages?.length) return NextResponse.json({ error: 'messages required' }, { status: 400 });
        const transcript = body.messages.map((m) => `${m.role}: ${m.content}`).join('\n');
        const reply = await provider.chat(
          [
            { role: 'system', content: SPEAKING_EXTRACT_SYSTEM },
            { role: 'user', content: transcript },
          ],
          { json: true, temperature: 0.2 },
        );
        return NextResponse.json(extractJson(reply));
      }

      case 'speaking-roleplay': {
        // scenario: preset key, free text, or default preset.
        const scenarioText =
          (body.scenario && SPEAKING_SCENARIOS[body.scenario]) ||
          body.scenario ||
          SPEAKING_SCENARIOS['tutorial-discussion'];
        const persona = body.persona?.trim() || 'a Monash University tutorial tutor';
        const system = fillTemplate(SPEAKING_ROLEPLAY_SYSTEM, { persona, scenario: scenarioText });
        const history = body.messages ?? [];
        const messages: ChatMessage[] = [
          { role: 'system', content: system },
          ...history,
        ];
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const encoder = new TextEncoder();
            try {
              for await (const delta of provider.stream(messages, { temperature: 0.7 })) {
                controller.enqueue(encoder.encode(delta));
              }
            } catch (err) {
              controller.enqueue(encoder.encode(`\n[error: ${err instanceof Error ? err.message : String(err)}]`));
            } finally {
              controller.close();
            }
          },
        });
        return new NextResponse(stream, {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' },
        });
      }

      default:
        return NextResponse.json({ error: `unknown action: ${String(body.action)}` }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof ProviderConfigError) return configError(err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}