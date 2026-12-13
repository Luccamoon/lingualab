'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Plays one transcript segment from the lecture audio using a single Howler
 * instance, with playback-rate control. Falls back to speech synthesis when
 * there is no audio file (e.g. a YouTube lecture without local audio) or when
 * the stored file cannot be loaded.
 */
export function useSegmentPlayer(audioUrl?: string) {
  const howlRef = useRef<import('howler').Howl | null>(null);
  const [rate, setRate] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    setAudioFailed(false);
    if (!audioUrl) return;
    import('howler').then(({ Howl }) => {
      if (!active) return;
      const howl = new Howl({ src: [audioUrl], html5: true });
      howl.on('end', () => setPlaying(false));
      // The stored file can be missing or unreadable; switch to speech instead of
      // staying silent forever.
      howl.on('loaderror', () => {
        setAudioFailed(true);
        setPlaying(false);
      });
      howlRef.current = howl;
    });
    return () => {
      active = false;
      howlRef.current?.unload();
      howlRef.current = null;
    };
  }, [audioUrl]);

  const stop = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    howlRef.current?.stop();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    setPlaying(false);
  }, []);

  const playSegment = useCallback(
    (start: number, end: number, fallbackText: string) => {
      stop();
      const howl = howlRef.current;
      if (howl && !audioFailed && end > start) {
        howl.rate(rate);
        howl.seek(start);
        howl.play();
        setPlaying(true);
        const durationMs = ((end - start) / rate) * 1000;
        stopTimer.current = setTimeout(() => {
          howl.pause();
          setPlaying(false);
        }, durationMs + 120);
        return;
      }
      // No usable audio: speak the sentence so dictation still works offline.
      if (typeof speechSynthesis !== 'undefined') {
        const u = new SpeechSynthesisUtterance(fallbackText);
        u.lang = 'en-US';
        u.rate = rate;
        u.onend = () => setPlaying(false);
        setPlaying(true);
        speechSynthesis.speak(u);
      }
    },
    [rate, stop, audioFailed],
  );

  useEffect(() => stop, [stop]);

  return { rate, setRate, playing, playSegment, stop, hasAudio: Boolean(audioUrl) && !audioFailed };
}
