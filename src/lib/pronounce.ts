// Pronunciation playback: mp3 via Howler when a card has audioUrl,
// otherwise Web Speech API (speechSynthesis) so practice works offline.

import { Howl } from 'howler';

let current: Howl | null = null;
let voiceCache: SpeechSynthesisVoice | null = null;

function pickEnglishVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  if (voiceCache) return voiceCache;
  const voices = speechSynthesis.getVoices();
  voiceCache =
    voices.find((v) => v.lang === 'en-US' && /natural|google|aria|jenny/i.test(v.name)) ??
    voices.find((v) => v.lang === 'en-US') ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null;
  return voiceCache;
}

// Voices load asynchronously in some browsers; refresh the cache when ready.
if (typeof speechSynthesis !== 'undefined') {
  speechSynthesis.addEventListener('voiceschanged', () => {
    voiceCache = null;
    pickEnglishVoice();
  });
}

export function speechAvailable(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopPronunciation(): void {
  if (current) {
    current.stop();
    current.unload();
    current = null;
  }
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/** Speak a word. Returns true if a playback path was started. */
export function pronounce(word: string, audioUrl?: string): boolean {
  stopPronunciation();
  if (audioUrl) {
    current = new Howl({ src: [audioUrl], format: ['mp3'], html5: true });
    current.play();
    return true;
  }
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  const utterance = new SpeechSynthesisUtterance(word);
  utterance.lang = 'en-US';
  utterance.rate = 0.9;
  const voice = pickEnglishVoice();
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
  return true;
}