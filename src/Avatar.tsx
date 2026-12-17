import { frameFor } from "./eyewear";
import { holograms } from "./holograms";
import { useId } from "react";
import { palettes, type TeacherPreferences } from "./teacher-preferences";

export type Mood = "standby" | "ready" | "reading" | "speaking" | "listening";
export function Avatar({
  profile,
  mood,
  size = 168,
}: {
  profile: TeacherPreferences;
  mood: Mood;
  size?: number;
}) {
  const id = useId();
  const { shell, trim, ink, ear } = palettes[profile.color];
  const frames = frameFor(profile.eyewear, profile.frameColor);
  const classic = profile.color === "Sage";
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
        <linearGradient id={id+"prism"} x2="1" y2="0.35">
          <stop stopColor="#6040cf"/>
          <stop offset=".5" stopColor="#009bbc"/>
          <stop offset="1" stopColor="#8b50de"/>
        </linearGradient>
        <linearGradient id={id+"glint"} x1="0" x2="1" y1="0" y2=".14">
          <stop stopColor="#baffff" stopOpacity="0"/>
          <stop offset=".5" stopColor="#baffff" stopOpacity=".54"/>
          <stop offset="1" stopColor="#baffff" stopOpacity="0"/>
        </linearGradient>
        <pattern id={id+"scan"} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 1H4" stroke="#abffff" strokeWidth="1.3"/>
        </pattern>
        <linearGradient id={id + "avHead"} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={classic ? "#eef4df" : shell} />
          <stop offset="1" stopColor={classic ? "#d6e3c0" : trim} />
        </linearGradient>
        <linearGradient id={id + "avVisor"} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#f8fbf1" />
          <stop offset="1" stopColor="#e5eed6" />
        </linearGradient>
        <radialGradient id={id + "avHalo"}>
          <stop offset="0.55" stopColor="#9dc39a" stopOpacity="0" />
          <stop offset="0.8" stopColor="#9dc39a" stopOpacity="0.7" />
          <stop offset="1" stopColor="#9dc39a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="halo" cx="100" cy="106" r="96" fill={`url(#${id}avHalo)`} />
      <circle className="ring" cx="100" cy="106" r="82" />
      <g className="body">
        <line className="stem" x1="100" y1="42" x2="100" y2="22" />
        <circle className="bulb" cx="100" cy="17" r="7" />
        <rect
          className="ear" style={classic || mood === "listening" ? undefined : { fill: ear, stroke: ink }}
          x="22"
          y="88"
          width="12"
          height="34"
          rx="6"
        />
        <rect
          className="ear" style={classic || mood === "listening" ? undefined : { fill: ear, stroke: ink }}
          x="166"
          y="88"
          width="12"
          height="34"
          rx="6"
        />
        <rect
          className="head" style={classic ? undefined : { stroke: ink }}
          x="32"
          y="42"
          width="136"
          height="128"
          rx="44"
          fill={`url(#${id}avHead)`}
        />
        <rect
          className="visor"
          x="48"
          y="64"
          width="104"
          height="70"
          rx="30"
          fill={`url(#${id}avVisor)`}
        />
        <g className="face">
          <path className="brow left" d="M64 82 q13 -8 26 -1" />
          <path className="brow right" d="M110 81 q13 -7 26 1" />
          {[78, 122].map(x => (
            <g key={x} className={"eye " + (x === 78 ? "left" : "right")}>
              <g transform={`translate(${x} 100)`}>
                {profile.face === "Pixel" ? (
                  <rect x="-11" y="-12" width="22" height="24" rx="3" className="white" />
                ) : profile.face === "Spark" ? (
                  <path d="M0 -15 L6 -6 15 0 6 6 0 15 -6 6 -15 0 -6 -6Z" className="white" />
                ) : <ellipse rx="11" ry="12" className="white" />}
                {profile.face === "Pixel"
                  ? <rect x="-4" y="-4" width="10" height="10" className="pupil" />
                  : <circle cx="1" cy="1" r="5.5" className="pupil" />}
                <circle cx="3.5" cy="-2.5" r="1.8" className="glint" />
              </g>
            </g>
          ))}
          <ellipse className="cheek" cx="62" cy="118" rx="7" ry="4" />
          <ellipse className="cheek" cx="138" cy="118" rx="7" ry="4" />
          <path className="mouth smile" d="M86 122 q14 12 28 0" />
          <path className="mouth flat" d="M89 123 h22" />
          <ellipse className="mouth talking" cx="100" cy="123" rx="13" ry="10" />
        </g>
        {frames && (profile.eyewear !== "Auto" || mood === "reading") && (
          <g transform="translate(100 98) scale(.21 .19)" stroke={frames.color}
            strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            {[1,-1].map(side=><g key={side} transform={`scale(${side} 1)`}>
              <path d={frames.lens} fill={frames.tint}/>
              <path d={frames.detail} fill="none"/>
            </g>)}
          </g>
        )}
        {[profile.hair,profile.facialHair].flatMap(style=>holograms[style].map(([start,...segments],i)=>{
          const d="M"+start.join(" ")+segments.map(s=>(s.length===2?"L":"C")+s.join(" ")).join("")+"Z";
          const clip = id+style.replaceAll(" ", "")+i;
          return <g key={style+i} opacity=".89">
            <path d={d} fill={`url(#${id}prism)`} stroke="#77faff" strokeWidth="1.6"/>
            <path d={d} fill={`url(#${id}scan)`}/>
            <clipPath id={clip}><path d={d}/></clipPath>
            <g clipPath={`url(#${clip})`}>
              <rect className="holoRibbon" width="54" height="200" fill={`url(#${id}glint)`}/>
            </g>
          </g>;
        }))}
        {profile.outfit === "Scarf" ? (
          <g fill="#c94d36">
            <path d="M72 159 H92 L84 190 H64Z" />
            <path d="M68 178 H87" stroke="#e0a53a" strokeWidth="4" />
            <rect x="48" y="148" width="104" height="19" rx="9" />
          </g>
        ) : profile.outfit === "Varsity" ? (
          <g>
            <rect x="56" y="148" width="88" height="37" rx="15" fill={ink} />
            <path d="M74 149 L100 166 126 149" stroke={trim} strokeWidth="7" fill="none" />
            <circle cx="100" cy="176" r="4" fill="#e0a53a" />
          </g>
        ) : (
          <path d="M79 149 L121 171 V149 L79 171Z" fill="#e0a53a" />
        )}
        <g className="thinking">
          <circle cx="156" cy="58" r="4" />
          <circle cx="168" cy="46" r="5.5" />
          <circle cx="182" cy="32" r="7" />
        </g>
      </g>
    </svg>
  );
}
