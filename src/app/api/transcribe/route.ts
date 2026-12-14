import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { chargeQuota, peekQuota, resolveDay } from '@/lib/server/quota';
import { toLecture } from '@/lib/server/mappers';
import { newId } from '@/lib/id';
import {
  transcribeBuffer,
  transcribeYouTube,
  youtubeToolsAvailable,
  TranscribeError,
  type TranscriptSegment,
} from '@/lib/server/transcribe';

export const runtime = 'nodejs';
export const maxDuration = 300;

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');
// Whisper rejects audio above 25 MB; fail fast instead of buffering it first.
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** The whole multipart body: the audio limit plus room for the envelope and title. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 1024 * 1024;
/** A longer hint is nonsense; ignoring it beats building a broken timeline. */
const MAX_DURATION_SECONDS = 12 * 60 * 60;

/**
 * Read a multipart body that arrived without a usable content-length, stopping the
 * moment it passes the cap. `req.formData()` buffers whatever the client sends first,
 * so a chunked upload could fill memory before the size check ever ran.
 * Returns 413 instead of a form once the body is too large.
 */
async function readCappedForm(req: NextRequest, contentType: string): Promise<FormData | NextResponse> {
  if (!req.body) return NextResponse.json({ error: 'audio file required' }, { status: 400 });
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return NextResponse.json({ error: 'Audio file is too large (max 25 MB).' }, { status: 413 });
    }
    chunks.push(value);
  }
  // Parsed from the bytes just counted, with the original content-type so the multipart
  // boundary and the filename still come through.
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData();
}

/** The audio length the browser read from the file, or undefined when it is unusable. */
function parseDuration(raw: FormDataEntryValue | null): number | undefined {
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_DURATION_SECONDS) return undefined;
  return seconds;
}

async function persistLecture(
  userId: string,
  title: string,
  segments: TranscriptSegment[],
  audioUrl?: string,
) {
  const id = newId('lec-');
  const row = await prisma.lecture.create({
    data: {
      id,
      userId,
      title,
      audioUrl: audioUrl ?? null,
      createdAt: new Date(),
      segments: {
        create: segments.map((s, i) => ({
          id: newId('seg-'),
          order: i,
          start: s.start,
          end: s.end,
          text: s.text,
        })),
      },
    },
    include: { segments: true },
  });
  return toLecture(row);
}

/**
 * Refuse before any paid work when today's allowance is already spent.
 *
 * The counter itself is written only after the provider answered: a missing key, an
 * unreachable host or a rejected file must not cost the user one of five daily slots.
 */
async function refuseWhenSpent(userId: string, day: string): Promise<NextResponse | null> {
  const quota = await peekQuota(userId, 'transcribe', day);
  if (quota.allowed) return null;
  return NextResponse.json(
    {
      error: `Daily transcription limit reached (${quota.limit} per day). Try again tomorrow.`,
      remaining: 0,
      limit: quota.limit,
    },
    { status: 429 },
  );
}

function fail(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const status = err instanceof TranscribeError ? 502 : 500;
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const contentType = req.headers.get('content-type') ?? '';
  const day = resolveDay(req.headers.get('x-lingualab-day'));
  try {
    // YouTube URL (JSON body).
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as { url?: string; title?: string };
      if (!body.url) return NextResponse.json({ error: 'url required' }, { status: 400 });
      const denied = await refuseWhenSpent(auth.id, day);
      if (denied) return denied;
      const segments = await transcribeYouTube(body.url);
      await chargeQuota(auth.id, 'transcribe', day);
      const lecture = await persistLecture(auth.id, body.title ?? 'YouTube lecture', segments);
      return NextResponse.json(lecture);
    }

    // Audio upload (multipart).
    if (contentType.includes('multipart/form-data')) {
      const declared = Number(req.headers.get('content-length') ?? 0);
      if (declared > MAX_BODY_BYTES) {
        return NextResponse.json({ error: 'Audio file is too large (max 25 MB).' }, { status: 413 });
      }
      // A declared length is cheap to trust; without one (chunked upload) the body is
      // read under the same cap instead of being buffered whole.
      const form = declared > 0 ? await req.formData() : await readCappedForm(req, contentType);
      if (form instanceof NextResponse) return form;
      const file = form.get('file');
      const title = String(form.get('title') ?? 'Uploaded lecture');
      const duration = parseDuration(form.get('duration'));
      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'audio file required' }, { status: 400 });
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Audio file is too large (max 25 MB).' }, { status: 413 });
      }
      const denied = await refuseWhenSpent(auth.id, day);
      if (denied) return denied;
      const buffer = Buffer.from(await file.arrayBuffer());
      const segments = await transcribeBuffer(buffer, file.name, file.type || 'audio/mpeg', { duration });
      // Charged only now that the paid call succeeded, and before anything is written,
      // so a failed counter never leaves an orphaned audio file behind.
      await chargeQuota(auth.id, 'transcribe', day);

      // Keep the audio so the dictation player can replay it. A lecture row that
      // never lands must not leave the file behind: no row would reference it, so
      // nothing would ever delete it.
      await mkdir(UPLOAD_DIR, { recursive: true });
      const safeName = `${newId('audio-')}${path.extname(file.name) || '.mp3'}`;
      const filePath = path.join(UPLOAD_DIR, safeName);
      await writeFile(filePath, buffer);
      try {
        const lecture = await persistLecture(auth.id, title, segments, `/api/audio/${safeName}`);
        return NextResponse.json(lecture);
      } catch (err) {
        await unlink(filePath).catch(() => {});
        throw err;
      }
    }

    return NextResponse.json({ error: 'send JSON {url} or multipart audio file' }, { status: 400 });
  } catch (err) {
    return fail(err);
  }
}

/** Capability probe: lets the page hide the YouTube box when it cannot work here. */
export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ youtube: await youtubeToolsAvailable() });
}
