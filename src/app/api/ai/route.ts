import { NextRequest, NextResponse } from 'next/server';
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
  const body = (await req.json()) as {
    action: Action;
    text?: string;
    scenario?: string;
    persona?: string;
    messages?: ChatMessage[];
  };

  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return configError(err);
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