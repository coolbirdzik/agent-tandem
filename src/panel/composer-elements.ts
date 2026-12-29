// Composer controls used by several modules.
import { element } from './context';

export const chatInput = element<HTMLTextAreaElement>('chat-input');
export const chatProvider = element<HTMLSelectElement>('chat-provider');
export const chatAccess = element<HTMLSelectElement>('chat-access');
export const chatModel = element<HTMLSelectElement>('chat-model');
export const chatEffort = element<HTMLSelectElement>('chat-effort');
export const reasoningSlider = element<HTMLInputElement>('reasoning-slider');
export const reasoningTrigger = element<HTMLButtonElement>('reasoning-trigger');
export const chatFastMode = element<HTMLButtonElement>('chat-fast-mode');
export const fastModeChip = element<HTMLButtonElement>('fast-mode-chip');
export const modelTrigger = element<HTMLButtonElement>('model-trigger');
