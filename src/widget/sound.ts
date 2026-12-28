export interface Chime {
  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock(): void;
  /** False until unlocked. */
  ready(): boolean;
  play(): void;
  dispose(): void;
}

/** A short two-note chime made in the browser: no audio file to load or allow in a security policy. */
export function createChime(): Chime {
  let context: AudioContext | null = null;
  let lastPlayed = 0;

  function note(audio: AudioContext, frequency: number, start: number): void {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.36);
  }

  return {
    unlock() {
      if (typeof AudioContext === 'undefined') return;
      try {
        context ??= new AudioContext();
        if (context.state !== 'running') void context.resume().catch(() => {});
      } catch {}
    },
    ready: () => context?.state === 'running',
    play() {
      // A burst of messages should sound once.
      if (context?.state !== 'running' || Date.now() - lastPlayed < 1000) return;
      lastPlayed = Date.now();
      note(context, 659, context.currentTime);
      note(context, 880, context.currentTime + 0.11);
    },
    dispose() {
      void context?.close().catch(() => {});
      context = null;
    },
  };
}
