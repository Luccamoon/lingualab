// Generates a small spoken WAV file for end-to-end Whisper testing.
// Uses the Windows SAPI voice via PowerShell (no extra deps), then converts
// the produced audio to 16 kHz mono WAV with a minimal PCM re-encoder.
//
// Usage: node scripts/make-test-audio.mjs [output.wav]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OUT = process.argv[2] ?? path.join(process.cwd(), 'test-audio.wav');
const TEXT = 'The algorithm analyzes the data and returns a significant result.';

const tmp = path.join(os.tmpdir(), `lingualab-tts-${Date.now()}.wav`);
const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${tmp.replace(/'/g, "''")}'); $s.Speak('${TEXT.replace(/'/g, "''")}'); $s.Dispose()`;
execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });

// Re-encode whatever SAPI produced into 16 kHz mono 16-bit PCM WAV.
const buf = readFileSync(tmp);
unlinkSync(tmp);

function findChunk(buffer, id, from = 12) {
  let off = from;
  while (off + 8 <= buffer.length) {
    const size = buffer.readUInt32LE(off + 4);
    if (buffer.toString('ascii', off, off + 4) === id) return { off: off + 8, size };
    off += 8 + size + (size % 2);
  }
  return null;
}

const fmt = findChunk(buf, 'fmt ');
const data = findChunk(buf, 'data');
if (!fmt || !data) throw new Error('Unexpected WAV layout from SAPI.');
const channels = buf.readUInt16LE(fmt.off + 2);
const srcRate = buf.readUInt32LE(fmt.off + 4);
const bits = buf.readUInt16LE(fmt.off + 14);
if (bits !== 16) throw new Error(`Expected 16-bit SAPI output, got ${bits}.`);

const TARGET = 16000;
const frames = Math.floor(data.size / (2 * channels));
const outFrames = Math.floor((frames * TARGET) / srcRate);
const pcm = Buffer.alloc(outFrames * 2);
for (let i = 0; i < outFrames; i++) {
  const srcPos = (i * srcRate) / TARGET;
  const i0 = Math.min(frames - 1, Math.floor(srcPos));
  const i1 = Math.min(frames - 1, i0 + 1);
  const frac = srcPos - i0;
  let s0 = 0;
  let s1 = 0;
  for (let c = 0; c < channels; c++) {
    s0 += buf.readInt16LE(data.off + (i0 * channels + c) * 2);
    s1 += buf.readInt16LE(data.off + (i1 * channels + c) * 2);
  }
  s0 /= channels;
  s1 /= channels;
  const sample = Math.max(-32768, Math.min(32767, Math.round(s0 + (s1 - s0) * frac)));
  pcm.writeInt16LE(sample, i * 2);
}

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(TARGET, 24);
header.writeUInt32LE(TARGET * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(pcm.length, 40);
writeFileSync(OUT, Buffer.concat([header, pcm]));
console.log(`Wrote ${OUT} (${(pcm.length / 2 / TARGET).toFixed(1)}s): "${TEXT}"`);