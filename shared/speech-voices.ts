// Built-in voices supported by gpt-4o-mini-tts.
export const speechVoices = [
  "alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin",
  "nova", "onyx", "sage", "shimmer", "verse",
] as const;
export type SpeechVoice = typeof speechVoices[number];
export const defaultVoice: SpeechVoice = "coral";
