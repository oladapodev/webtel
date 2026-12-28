import { createChime } from '../widget/sound.ts';

const STORAGE_KEY = 'webtel-sound';
const chime = createChime();

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {}
}

export function playMessageSound(): void {
  if (soundEnabled()) chime.play();
}

export function unlockSoundOnInteraction(): () => void {
  const events = ['pointerup', 'keydown'] as const;
  // The click on Sign in happens before this runs.
  if (navigator.userActivation?.hasBeenActive) chime.unlock();
  for (const event of events) window.addEventListener(event, chime.unlock);
  return () => {
    for (const event of events) window.removeEventListener(event, chime.unlock);
  };
}
