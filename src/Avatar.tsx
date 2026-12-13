export type Mood = "standby" | "ready" | "reading" | "speaking" | "listening";
export function Avatar({
  mood,
  size = 168,
}: {
  mood: Mood;
  size?: number;
}) {
  return (
    <svg
      className={"avatar " + mood}
      viewBox="0 0 200 200"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="avHead" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#eef4df" />
          <stop offset="1" stopColor="#d6e3c0" />
        </linearGradient>
        <linearGradient id="avVisor" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#f8fbf1" />
          <stop offset="1" stopColor="#e5eed6" />
        </linearGradient>
        <radialGradient id="avHalo">
          <stop offset="0.55" stopColor="#9dc39a" stopOpacity="0" />
          <stop offset="0.8" stopColor="#9dc39a" stopOpacity="0.7" />
          <stop offset="1" stopColor="#9dc39a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="halo" cx="100" cy="106" r="96" fill="url(#avHalo)" />
      <circle className="ring" cx="100" cy="106" r="82" />
      <g className="body">
        <line className="stem" x1="100" y1="42" x2="100" y2="22" />
        <circle className="bulb" cx="100" cy="17" r="7" />
        <rect
          className="ear"
          x="22"
          y="88"
          width="12"
          height="34"
          rx="6"
        />
        <rect
          className="ear"
          x="166"
          y="88"
          width="12"
          height="34"
          rx="6"
        />
        <rect
          className="head"
          x="32"
          y="42"
          width="136"
          height="128"
          rx="44"
          fill="url(#avHead)"
        />
        <rect
          className="visor"
          x="48"
          y="64"
          width="104"
          height="70"
          rx="30"
          fill="url(#avVisor)"
        />
        <g className="face">
          <path className="brow left" d="M64 82 q13 -8 26 -1" />
          <path className="brow right" d="M110 81 q13 -7 26 1" />
          <g className="eye left">
            <ellipse cx="78" cy="100" rx="11" ry="12" className="white" />
            <circle className="pupil" cx="79" cy="101" r="5.5" />
            <circle className="glint" cx="81.5" cy="97.5" r="1.8" />
          </g>
          <g className="eye right">
            <ellipse cx="122" cy="100" rx="11" ry="12" className="white" />
            <circle className="pupil" cx="123" cy="101" r="5.5" />
            <circle className="glint" cx="125.5" cy="97.5" r="1.8" />
          </g>
          <ellipse className="cheek" cx="62" cy="118" rx="7" ry="4" />
          <ellipse className="cheek" cx="138" cy="118" rx="7" ry="4" />
          <path className="mouth smile" d="M86 122 q14 12 28 0" />
          <path className="mouth flat" d="M89 123 h22" />
          <ellipse className="mouth talking" cx="100" cy="123" rx="13" ry="10" />
        </g>
        <g className="thinking">
          <circle cx="156" cy="58" r="4" />
          <circle cx="168" cy="46" r="5.5" />
          <circle cx="182" cy="32" r="7" />
        </g>
      </g>
    </svg>
  );
}
