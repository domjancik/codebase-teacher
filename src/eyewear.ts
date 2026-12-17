// One side of a frame in visor coordinates, mirrored at the bridge.
export const frames = {
  "Round gold": {
    color: "#ffc358", tint: "#ffbd3810",
    lens: "M-30 0a74 74 0 1 1-148 0a74 74 0 1 1 148 0Z",
    detail: "M-178 -8H-205 M-30 -6Q-14 -18 0 -18",
  },
  "Browline": {
    color: "#ffb68a", tint: "#ffad6018",
    lens: "M-189 -44Q-189 -62 -162 -63L-66 -63Q-22 -63 -24 -31L-31 9C-36 52 -64 74 -106 74C-153 74 -179 45 -185 3Z",
    detail: "M-202 -46L-188 -46Q-188 -56 -161 -56H-67Q-31 -56 -28 -33L-26 -21Q-16 -33 0 -33",
  },
  "Square": {
    color: "#82eaff", tint: "#45bfff25",
    lens: "M-188 -39Q-188 -62 -165 -62H-46Q-22 -62 -22 -39V37Q-22 62 -46 62H-165Q-188 62 -188 37Z",
    detail: "M-188 -32H-206 M-22 -17H0 M-164 -41H-134",
  },
  "Cat eye": {
    color: "#ff91ca", tint: "#ed4c9d22",
    lens: "M-207 -79Q-172 -59 -128 -63Q-20 -74 -23 -10Q-28 64 -102 64Q-179 66 -188 -22Z",
    detail: "M-197 -57Q-150 -34 -109 -50 M-23 -10Q-12 -18 0 -18",
  },
  "Aviators": {
    color: "#e0d4ff", tint: "#5137b65c",
    lens: "M-184 -27Q-175 -70 -120 -65L-55 -59Q-16 -54 -25 -9Q-42 63 -112 72Q-199 74 -184 -27Z",
    detail: "M-182 -32H-206 M-54 -59H0 M-25 -17Q-12 -25 0 -25 M-147 -30L-129 -46",
  },
} as const;
export const eyewear = ["Auto", "None", ...Object.keys(frames) as (keyof typeof frames)[]] as const;
export type Eyewear = typeof eyewear[number];

export const frameColors = {
  Original: "", Gold: "#ffc358", Ice: "#82eaff", Pink: "#ff91ca",
  Violet: "#c6a5ff", Mint: "#69ffc5", Pearl: "#f7fafc",
} as const;
export type FrameColor = keyof typeof frameColors;

export function frameFor(style: Eyewear, color: FrameColor) {
  if (style === "None") return;
  const frame = frames[style === "Auto" ? "Round gold" : style];
  return { ...frame, color: frameColors[color] || frame.color };
}
