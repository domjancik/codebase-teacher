import { eyewear, frameColors, type FrameColor, type Eyewear } from "./eyewear";
import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, Check, RotateCcw, Square, Volume2, X } from "lucide-react";
import { speechVoices, type SpeechVoice } from "../shared/speech-voices";
import { Teacher, TeacherProfile } from "./Teacher";
import {
  defaultTeacher, faces, hairstyles, facialStyles, nameLimit, outfits, palettes, type TeacherPreferences,
} from "./teacher-preferences";
import "./teacher-customizer.css";

// Perceived sound of the English narration, independent of the teacher profile.
const voiceSound: Record<SpeechVoice, "Female" | "Male" | "Neutral"> = {
  alloy: "Neutral",
  ash: "Male",
  ballad: "Male",
  cedar: "Male",
  coral: "Female",
  echo: "Male",
  fable: "Male",
  marin: "Female",
  nova: "Female",
  onyx: "Male",
  sage: "Female",
  shimmer: "Female",
  verse: "Male",
};

type Props = { hasVoice: boolean; beginPreview: () => (() => void) | undefined; onSave: (profile: TeacherPreferences) => void };

export function TeacherCustomizer(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="customizeTeacher" aria-label="Customize teacher" title="Customize teacher"
      aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Bot size={18} /><span>Customize teacher</span>
    </button>
    {open && createPortal(
      <Editor {...props} onClose={() => setOpen(false)} />, document.body,
    )}
  </>;
}

function Editor({ hasVoice, beginPreview, onSave, onClose }: Props & { onClose: () => void }) {
  const profile = useContext(TeacherProfile);
  const [draft, setDraft] = useState(profile);
  const [sample, setSample] = useState<"idle" | "loading" | "playing" | "error">("idle");
  const cancelSample = useRef<(() => void) | null>(null);
  useEffect(() => {
    setSample("idle");
    return () => cancelSample.current?.();
  }, [draft.voice]);
  function toggleSample() {
    if (cancelSample.current) return cancelSample.current();
    const audio = new Audio();
    const restore = beginPreview();
    const stop = (failed = false) => {
      if (cancelSample.current !== stop) return;
      cancelSample.current = null;
      audio.onplaying = audio.onended = audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      restore?.();
      setSample(failed ? "error" : "idle");
    };
    cancelSample.current = stop;
    setSample("loading");
    audio.onplaying = () => setSample("playing");
    audio.onended = () => stop();
    audio.onerror = () => stop(true);
    audio.src = "/api/voice/preview/" + draft.voice;
    void audio.play().catch(() => stop(true));
  }
  const sampling = sample === "loading" || sample === "playing";
  const [previewFrames, setPreviewFrames] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const colors = Object.keys(palettes) as TeacherPreferences["color"][];
  const palette = palettes[draft.color];
  return (
    <dialog ref={dialog} className="teacherEditor" aria-labelledby="teacherTitle" onClose={onClose}>
      <form onSubmit={e => {
        e.preventDefault();
        onSave({ ...draft, name: draft.name.trim() || defaultTeacher.name });
        dialog.current?.close();
      }}>
        <header>
          <h2 id="teacherTitle">Customize teacher</h2>
          <button type="button" aria-label="Cancel" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </header>
        <div className="teacherPreview" style={{ backgroundColor: palette.shell }}>
          <TeacherProfile.Provider value={previewFrames && draft.eyewear === "Auto" ? {...draft, eyewear:"Round gold"} : draft}>
            <Teacher state={sample === "playing" ? "speaking" : "ready"} />
          </TeacherProfile.Provider>
          <bdi>{draft.name.trim() || defaultTeacher.name}</bdi>
        </div>
        <div className="teacherFields">
          <label>Name
            <input value={draft.name} dir="auto" placeholder={defaultTeacher.name} maxLength={nameLimit}
              onChange={e => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label>Voice
            <select value={draft.voice} aria-describedby="voiceHelp"
              onChange={e => setDraft({ ...draft, voice: e.target.value as SpeechVoice })}>
              {speechVoices.map(v => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)} · {voiceSound[v]}</option>)}
            </select>
          </label>
          <div className="sampleControls">
            {hasVoice && <button type="button" className="outline" onClick={toggleSample}>
              {sampling ? <Square size={14} /> : <Volume2 size={16} />}
              {sample === "loading" ? "Cancel" : sampling ? "Stop preview" : "Preview voice"}
            </button>}
            <small id="voiceHelp" role="status">
              {!hasVoice ? "Voice is off. Set OPENAI_API_KEY on the server to enable AI narration."
                : sample === "error" ? "Couldn’t play this voice. Try again."
                : sample === "loading" ? "Preparing sample…"
                : "Labels reflect how voices sound in English. Short replies like “Let me check” are prerecorded."}
            </small>
          </div>
          <fieldset>
            <legend>Color <small>{draft.color}</small></legend>
            <div className="teacherChoices swatches">
              {colors.map(color => (
                <label key={color} title={color}>
                  <input type="radio" name="color" aria-label={color} value={color}
                    checked={draft.color === color} onChange={() => setDraft({ ...draft, color })} />
                  <span style={{ backgroundColor: palettes[color].shell }}>
                    {draft.color === color && <Check size={17} color={color === "Slate" ? "white" : "#1f3529"} />}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Outfit</legend>
            <div className="teacherChoices">
              {outfits.map(outfit => (
                <label key={outfit}>
                  <input type="radio" name="outfit" value={outfit}
                    checked={draft.outfit === outfit} onChange={() => setDraft({ ...draft, outfit })} />
                  <span>{outfit}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Face</legend>
            <div className="teacherChoices">
              {faces.map(face => (
                <label key={face}>
                  <input type="radio" name="face" value={face}
                    checked={draft.face === face} onChange={() => setDraft({ ...draft, face })} />
                  <span>{face}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="eyewearChoice">Eyewear
            <select aria-label="Eyewear" value={draft.eyewear}
              onChange={e=>setDraft({...draft,eyewear:e.target.value as Eyewear})}>
              {eyewear.map(style=><option key={style} value={style}>
                {style === "Auto" ? "Auto · while searching" : style === "Round gold" ? "Round" : style}
              </option>)}
            </select>
          </label>
          {draft.eyewear !== "None" && (
            <fieldset onFocus={() => setPreviewFrames(true)} onBlur={() => setPreviewFrames(false)}>
              <legend>Frame color <small>{draft.frameColor}</small></legend>
              <div className="teacherChoices swatches">
                {(Object.keys(frameColors) as FrameColor[]).map(color => (
                  <label key={color} title={color === "Original" ? "Use the frame’s original color" : color}>
                    <input type="radio" name="frameColor" aria-label={color + " frames"} value={color}
                      checked={draft.frameColor === color} onChange={() => setDraft({...draft, frameColor:color})} />
                    <span style={{background:frameColors[color] || "conic-gradient(#ffc358,#82eaff,#ff91ca,#c6a5ff,#ffc358)"}}>
                      {draft.frameColor === color && <Check size={17} color="#1f3529"/>}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset className="hologramFields">
            <legend>Holograms</legend>
            <label>Hair
              <select value={draft.hair} onChange={e=>setDraft({...draft,hair:e.target.value as TeacherPreferences["hair"]})}>
                {hairstyles.map(name=><option key={name}>{name}</option>)}
              </select>
            </label>
            <label>Facial hair
              <select value={draft.facialHair} onChange={e=>setDraft({...draft,facialHair:e.target.value as TeacherPreferences["facialHair"]})}>
                {facialStyles.map(name=><option key={name}>{name}</option>)}
              </select>
            </label>
          </fieldset>
        </div>
        <footer>
          <button type="button" onClick={() => setDraft(defaultTeacher)}>
            <RotateCcw size={14} /> Reset to defaults
          </button>
          <button className="primary">Save changes</button>
        </footer>
      </form>
    </dialog>
  );
}
