import type { CommandAction, CommandDefinition } from './commandMatcher';
import type { NativeLanguageCode } from './types';

export interface CommandExecutionContext {
  commandId: string;
  action: CommandAction;
  params?: CommandDefinition['params'];
  rawTranscript: string;
  handlers: CommandRuntimeHandlers;
}

export interface CommandRuntimeHandlers {
  changeLanguage: (language: NativeLanguageCode) => Promise<void>;
  showProgress: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stopTalking: () => Promise<void>;
  repeat: () => Promise<void>;
  adjustSpeed: (delta: number) => Promise<void>;
  nextSentence: () => Promise<void>;
  previousSentence: () => Promise<void>;
  setCaptions: (enabled: boolean) => Promise<void>;
  whatCanISay: () => Promise<void>;
  whatIsMyName: () => Promise<void>;
  whatLevel: () => Promise<void>;
  startOverOnboarding: () => Promise<void>;
  resetProgress: () => Promise<void>;
}

export type CommandHandler = (ctx: CommandExecutionContext) => Promise<void>;

const commandRegistry = new Map<string, CommandHandler>();

/**
 * Registers a command handler by action name or specific command ID.
 * Mirrors activityRegistry.ts so new commands can be added without modifying the loop.
 */
export function registerCommandAction(
  actionOrId: string,
  handler: CommandHandler
): void {
  commandRegistry.set(actionOrId, handler);
}

export function getCommandHandler(
  commandId: string,
  action: CommandAction
): CommandHandler | undefined {
  return commandRegistry.get(commandId) ?? commandRegistry.get(action);
}

export function listRegisteredCommandActions(): string[] {
  return Array.from(commandRegistry.keys());
}

// Register all built-in voice command actions
registerCommandAction('change_language', async ({ params, handlers }) => {
  const targetLang = params?.language;
  if (targetLang === 'mr' || targetLang === 'hi' || targetLang === 'en') {
    await handlers.changeLanguage(targetLang);
  }
});

registerCommandAction('show_progress', async ({ handlers }) => {
  await handlers.showProgress();
});

registerCommandAction('pause', async ({ handlers }) => {
  await handlers.pause();
});

registerCommandAction('resume', async ({ handlers }) => {
  await handlers.resume();
});

registerCommandAction('stop_talking', async ({ handlers }) => {
  await handlers.stopTalking();
});

registerCommandAction('repeat', async ({ handlers }) => {
  await handlers.repeat();
});

registerCommandAction('slower', async ({ handlers }) => {
  await handlers.adjustSpeed(-0.15);
});

registerCommandAction('faster', async ({ handlers }) => {
  await handlers.adjustSpeed(0.15);
});

registerCommandAction('next_sentence', async ({ handlers }) => {
  await handlers.nextSentence();
});

registerCommandAction('previous_sentence', async ({ handlers }) => {
  await handlers.previousSentence();
});

registerCommandAction('captions_on', async ({ handlers }) => {
  await handlers.setCaptions(true);
});

registerCommandAction('captions_off', async ({ handlers }) => {
  await handlers.setCaptions(false);
});

registerCommandAction('what_can_i_say', async ({ handlers }) => {
  await handlers.whatCanISay();
});

registerCommandAction('what_is_my_name', async ({ handlers }) => {
  await handlers.whatIsMyName();
});

registerCommandAction('what_level', async ({ handlers }) => {
  await handlers.whatLevel();
});

registerCommandAction('start_over_onboarding', async ({ handlers }) => {
  await handlers.startOverOnboarding();
});

registerCommandAction('reset_progress', async ({ handlers }) => {
  await handlers.resetProgress();
});
