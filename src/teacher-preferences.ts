import { eyewear, frameColors, type FrameColor, type Eyewear } from "./eyewear";
import { defaultVoice, speechVoices, type SpeechVoice } from "../shared/speech-voices";

export const palettes = {
  Sage: { shell: "#e2ecd1", trim: "#a9c093", ear: "#c5d6ae", ink: "#254232", glow: "#dcffd2" },
  Sky: { shell: "#9ed4ff", trim: "#488bc7", ear: "#6aaae2", ink: "#193f68", glow: "#b6eeff" },
  Lilac: { shell: "#ceb4fa", trim: "#9771cc", ear: "#b190ea", ink: "#432965", glow: "#edd6ff" },
  Rose: { shell: "#ffacb5", trim: "#c75e79", ear: "#e88394", ink: "#632a49", glow: "#ffd7e4" },
  Mango: { shell: "#ffcb70", trim: "#d18525", ear: "#ffa94e", ink: "#683617", glow: "#fff1bf" },
  Slate: { shell: "#77879b", trim: "#42526a", ear: "#596c84", ink: "#1f2b40", glow: "#e9f2ff" },
} as const;
export const outfits = ["Bow tie", "Scarf", "Varsity"] as const;
export const hairstyles = ["None", "Sweep", "Curls", "Spikes", "Bob", "Long waves", "Space buns", "Side ponytail", "Braids"] as const;
export const facialStyles = ["None", "Mustache", "Goatee", "Beard"] as const;
export const faces = ["Round", "Pixel", "Spark"] as const;
export type TeacherPreferences = {
  name: string;
  voice: SpeechVoice;
  color: keyof typeof palettes;
  outfit: typeof outfits[number];
  hair: typeof hairstyles[number];
  eyewear: Eyewear;
  frameColor: FrameColor;
  facialHair: typeof facialStyles[number];
  face: typeof faces[number];
};

export const defaultTeacher: TeacherPreferences = {
  name: "Teacher", voice: defaultVoice, color: "Sage", outfit: "Bow tie", face: "Round", eyewear: "Auto", frameColor: "Original", hair: "None", facialHair: "None",
};
export const nameLimit = 24;
export const preferenceKey = "teacher.preferences.v1";

export function readTeacher(): TeacherPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (!stored || typeof stored !== "object") return defaultTeacher;
    const name = typeof stored.name === "string" ? stored.name.trim() : "";
    return {
      name: name && name.length <= nameLimit ? name : defaultTeacher.name,
      voice: speechVoices.includes(stored.voice) ? stored.voice : defaultTeacher.voice,
      color: typeof stored.color === "string" && Object.hasOwn(palettes, stored.color)
        ? stored.color : defaultTeacher.color,
      outfit: outfits.includes(stored.outfit) ? stored.outfit : defaultTeacher.outfit,
      frameColor: typeof stored.frameColor === "string" && Object.hasOwn(frameColors, stored.frameColor)
        ? stored.frameColor : defaultTeacher.frameColor,
      eyewear: eyewear.includes(stored.eyewear) ? stored.eyewear : defaultTeacher.eyewear,
      hair: hairstyles.includes(stored.hair) ? stored.hair : defaultTeacher.hair,
      facialHair: facialStyles.includes(stored.facialHair) ? stored.facialHair : defaultTeacher.facialHair,
      face: faces.includes(stored.face) ? stored.face : defaultTeacher.face,
    };
  } catch {
    return defaultTeacher;
  }
}
