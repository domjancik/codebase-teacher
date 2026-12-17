import { frameFor } from "./eyewear";
import { Hologram } from "./hologram3d";
// The 3D teacher. A procedural robot built from primitives (no model or image
// assets, so the strict Content-Security-Policy holds) whose face is a 2D
// canvas mapped onto its visor. Every state is a target pose; the render loop
// eases towards it and layers time-based motion on top.
import {
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
} from "three";
import { defaultTeacher, palettes, type TeacherPreferences } from "./teacher-preferences";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type TeacherState =
  | "standby" // no lesson: drowsy, antenna drooping
  | "greeting" // setup screen: waves
  | "ready" // waiting for the learner, follows the cursor
  | "attentive" // the learner is typing: leans towards the composer
  | "searching" // retrieving sources: glasses on, documents orbit, magnifier
  | "thinking" // composing the reply: looks up, taps chin, sparks charge the bulb
  | "speaking" // voice playback: talks and gestures
  | "listening" // microphone open: leans in, ears glow with the level
  | "pointing" // a new board scene: turns and points at the board
  | "happy" // the learner's answer was supported: hop and spin
  | "concerned" // the answer conflicts with the source: tilts, raises a finger
  | "error"; // the turn failed: dizzy shrug

type Pose = {
  yaw: number; // head turn
  pitch: number; // head nod (positive looks down)
  roll: number; // head tilt
  turn: number; // whole body turn
  lean: number; // whole body lean towards the viewer
  lift: number; // vertical offset
  bob: number; // idle float amplitude
  lx: number;
  ly: number;
  lz: number;
  rx: number;
  ry: number;
  rz: number;
  droop: number; // antenna
  open: number; // eyelids
  lookX: number;
  lookY: number;
  smile: number;
  brow: number;
  docs: number;
  mag: number;
  sparks: number;
  finger: number;
  glasses: number;
  blush: number;
  glow: number; // bulb intensity
  ear: number; // ear glow
  follow: number; // how much the gaze follows the cursor
};

const REST: Pose = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  turn: 0,
  lean: 0,
  lift: 0,
  bob: 0.045,
  lx: -0.92,
  ly: -0.66,
  lz: 0.28,
  rx: 0.92,
  ry: -0.66,
  rz: 0.28,
  droop: 0,
  open: 1,
  lookX: 0,
  lookY: 0,
  smile: 0.6,
  brow: 0,
  docs: 0,
  mag: 0,
  sparks: 0,
  finger: 0,
  glasses: 0,
  blush: 0,
  glow: 0.7,
  ear: 0,
  follow: 0,
};

const POSES: Record<TeacherState, Partial<Pose>> = {
  standby: {
    pitch: 0.16,
    droop: 0.75,
    open: 0.32,
    smile: 0.2,
    glow: 0.15,
    bob: 0.03,
    lookY: -0.4,
  },
  greeting: { roll: 0.1, rx: 1.12, ry: 0.62, rz: 0.3, smile: 1, blush: 1 },
  ready: { follow: 1, smile: 0.7 },
  attentive: { turn: -0.42, lean: 0.06, lookX: -0.75, lookY: -0.35, roll: -0.06 },
  searching: {
    glasses: 1,
    docs: 1,
    mag: 1,
    lx: -0.62,
    ly: -0.2,
    lz: 0.7,
    rx: 0.6,
    ry: 0.12,
    lookY: -0.2,
    smile: 0.15,
    brow: 0.25,
    glow: 1,
    pitch: 0.05,
  },
  thinking: {
    pitch: -0.2,
    roll: 0.11,
    yaw: 0.16,
    lookX: 0.55,
    lookY: 0.75,
    rx: 0.3,
    ry: -0.2,
    rz: 0.76,
    lx: -0.86,
    ly: -0.74,
    lz: 0.2,
    sparks: 1,
    smile: 0,
    brow: -0.3,
    glow: 0.4,
  },
  speaking: {
    lx: -0.92,
    ly: -0.36,
    lz: 0.46,
    rx: 0.92,
    ry: -0.3,
    rz: 0.5,
    smile: 0.5,
    glow: 1,
    follow: 0.5,
  },
  listening: {
    lean: 0.13,
    roll: 0.12,
    open: 1.18,
    lx: -0.26,
    ly: -0.58,
    lz: 0.66,
    rx: 0.26,
    ry: -0.58,
    rz: 0.66,
    ear: 1,
    smile: 0.3,
    brow: -0.5,
    glow: 0.9,
    follow: 0.6,
  },
  pointing: {
    turn: 0.42,
    yaw: 0.2,
    pitch: -0.12,
    rx: 1.12,
    ry: 0.72,
    rz: 0.18,
    finger: 1,
    lookX: 0.8,
    lookY: 0.6,
    smile: 0.8,
    glow: 1,
  },
  happy: {
    lx: -1.05,
    ly: 0.62,
    lz: 0.2,
    rx: 1.05,
    ry: 0.62,
    rz: 0.2,
    smile: 1,
    blush: 1,
    glow: 1.4,
  },
  concerned: {
    roll: -0.2,
    rx: 0.66,
    ry: 0.08,
    rz: 0.66,
    finger: 1,
    smile: -0.35,
    brow: 0.7,
    glow: 0.9,
    lookY: -0.1,
  },
  error: {
    lx: -1.12,
    ly: -0.2,
    lz: 0.24,
    rx: 1.12,
    ry: -0.2,
    rz: 0.24,
    droop: 0.5,
    smile: -0.5,
    glow: 0.8,
  },
};

const BULB: Record<TeacherState, number> = {
  standby: 0x8fa886,
  greeting: 0xbfe8a8,
  ready: 0xbfe8a8,
  attentive: 0xbfe8a8,
  searching: 0xf0b74a,
  thinking: 0xf0b74a,
  speaking: 0xbfe8a8,
  listening: 0xf0b74a,
  pointing: 0xbfe8a8,
  happy: 0xfff0a0,
  concerned: 0xf0b74a,
  error: 0xe8735a,
};

const damp = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

function standard(color: number, roughness = 0.55) {
  return new MeshStandardMaterial({ color, roughness, metalness: 0.05 });
}

/** White document card with ruled lines and one highlighted line. */
function documentTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 164;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbfcf7";
  g.fillRect(0, 0, 128, 164);
  g.fillStyle = "#c9d4c0";
  for (let i = 0; i < 8; i++)
    g.fillRect(16, 22 + i * 16, i % 3 === 2 ? 62 : 96, 6);
  g.fillStyle = "#e9b54a";
  g.fillRect(16, 22 + 3 * 16, 96, 6);
  g.strokeStyle = "#8fa886";
  g.lineWidth = 5;
  g.strokeRect(2.5, 2.5, 123, 159);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function shadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  r.addColorStop(0, "rgba(20,40,28,0.34)");
  r.addColorStop(1, "rgba(20,40,28,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

export class TeacherScene {
  /** Reads the live microphone level (0..1) without touching React state. */
  level: () => number = () => 0;
  mouthOpening: () => number = () => 0;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(27, 1, 0.1, 50);
  private bot = new Group();
  private profile = defaultTeacher;
  private shell = new MeshPhysicalMaterial({
    roughness: 0.42,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
  });
  private trim = standard(0xa9c093);
  private ink = standard(0x254232, 0.45);
  private outfits = { "Bow tie": new Group(), Scarf: new Group(), Varsity: new Group() };
  private hair = new Hologram();
  private facialHair = new Hologram();
  private glasses?: {color:string; tint:string; lens:Path2D; detail:Path2D};
  private head = new Group();
  private antenna = new Group();
  private handL = new Group();
  private handR = new Group();
  private finger: Mesh;
  private magnifier = new Group();
  private docs: Mesh[] = [];
  private sparks: Mesh[] = [];
  private ears: Mesh[] = [];
  private earMaterial = new MeshStandardMaterial({
    color: 0xc5d6ae,
    roughness: 0.5,
    emissive: 0xf0b74a,
    emissiveIntensity: 0,
  });
  private bulbMaterial = new MeshStandardMaterial({
    color: 0xbfe8a8,
    emissive: 0xbfe8a8,
    emissiveIntensity: 0.7,
    roughness: 0.3,
  });
  private bulbColor = new Color(0xbfe8a8);
  private tint = new Color();
  private shadow: Mesh;
  private ring: Mesh;
  private face: HTMLCanvasElement;
  private faceTexture: CanvasTexture;
  private pose: Pose = { ...REST, ...POSES.standby };
  private target: Pose = { ...REST, ...POSES.standby };
  private state: TeacherState = "standby";
  private since = 0;
  private time = 0;
  private last = 0;
  private frame = 0;
  private blink = 2;
  private lid = 1;
  private gaze = { x: 0, y: 0 };
  private smoothLevel = 0;
  private hidden = false;
  private disposed = false;
  private observer?: IntersectionObserver;

  constructor(
    private canvas: HTMLCanvasElement,
    private reducedMotion = false,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera.position.set(0, 0.55, 8.3);
    this.camera.lookAt(0, 0.14, 0);

    this.scene.add(new HemisphereLight(0xffffff, 0x9fb38f, 1.5));
    const key = new DirectionalLight(0xfff6e2, 2.4);
    key.position.set(-3, 5, 6);
    const rim = new DirectionalLight(0xffd9a0, 1.3);
    rim.position.set(4, 2.5, -4);
    this.scene.add(key, rim);

    const { shell, trim, ink } = this;
    const amber = standard(0xe0a53a, 0.4);

    // Body with an amber bow tie and a chest light.
    const body = new Mesh(new RoundedBoxGeometry(1.14, 0.86, 0.92, 6, 0.38), shell);
    body.position.y = -0.76;
    const belt = new Mesh(new RoundedBoxGeometry(1.17, 0.2, 0.95, 4, 0.1), trim);
    belt.position.y = -0.98;
    const chest = new Mesh(new CircleGeometry(0.1, 24), this.bulbMaterial);
    chest.position.set(0, -0.72, 0.465);
    const tie = new Group();
    for (const side of [-1, 1]) {
      const wing = new Mesh(new ConeGeometry(0.13, 0.24, 18), amber);
      wing.rotation.z = (side * Math.PI) / 2;
      wing.position.x = side * 0.13;
      tie.add(wing);
    }
    tie.add(new Mesh(new SphereGeometry(0.065, 16, 12), amber));
    tie.position.set(0, -0.36, 0.44);
    const classic = this.outfits["Bow tie"];
    classic.add(belt, chest, tie);
    const { Scarf: scarf, Varsity: jacket } = this.outfits;
    const knit = standard(0xc94d36);
    const collar = new Mesh(new RoundedBoxGeometry(1.27, 0.24, 1.09, 5, 0.12), knit);
    collar.position.y = -0.39;
    const tail = new Mesh(new RoundedBoxGeometry(0.28, 0.65, 0.13, 4, 0.06), knit);
    tail.rotation.z = -0.19;
    tail.position.set(-0.29, -0.74, 0.5);
    const stripe = new Mesh(new RoundedBoxGeometry(0.29, 0.07, 0.14, 3, 0.03), amber);
    stripe.position.y = -0.2;
    tail.add(stripe);
    scarf.add(collar, tail);

    const coat = new Mesh(new RoundedBoxGeometry(1.2, 0.91, 0.98, 6, 0.32), ink);
    coat.position.y = -0.76;
    const hem = new Mesh(new RoundedBoxGeometry(1.14, 0.12, 0.92, 4, 0.06), trim);
    hem.position.y = -1.07;
    jacket.add(coat, hem);
    for (const side of [-1, 1]) {
      const lapel = new Mesh(new RoundedBoxGeometry(0.13, 0.57, 0.1, 4, 0.05), trim);
      lapel.rotation.z = -side * 0.83;
      lapel.position.set(side * 0.18, -0.47, 0.48);
      const button = new Mesh(new SphereGeometry(0.055, 12, 8), amber);
      button.position.set(0, -0.84 + side * 0.09, 0.49);
      jacket.add(lapel, button);
    }
    this.bot.add(body, classic, scarf, jacket);

    // Head: shell, dark glass visor and the canvas face in front of it.
    const skull = new Mesh(new RoundedBoxGeometry(1.74, 1.38, 1.32, 8, 0.52), shell);
    const glass = new Mesh(
      new RoundedBoxGeometry(1.4, 0.94, 0.16, 6, 0.3),
      new MeshPhysicalMaterial({
        color: 0x10221a,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.12,
      }),
    );
    glass.position.set(0, 0, 0.6);
    this.face = document.createElement("canvas");
    this.face.width = 512;
    this.face.height = 340;
    this.faceTexture = new CanvasTexture(this.face);
    this.faceTexture.colorSpace = SRGBColorSpace;
    const faceMesh = new Mesh(
      new PlaneGeometry(1.3, 0.84),
      new MeshBasicMaterial({
        map: this.faceTexture,
        transparent: true,
        toneMapped: false,
      }),
    );
    faceMesh.position.set(0, 0, 0.69);
    for (const side of [-1, 1]) {
      const ear = new Mesh(
        new CylinderGeometry(0.22, 0.22, 0.16, 28),
        this.earMaterial,
      );
      ear.rotation.z = Math.PI / 2;
      ear.position.set(side * 0.92, 0, 0);
      this.ears.push(ear);
      this.head.add(ear);
    }
    const stem = new Mesh(new CylinderGeometry(0.035, 0.045, 0.44, 12), trim);
    stem.position.y = 0.22;
    const bulb = new Mesh(new SphereGeometry(0.115, 24, 16), this.bulbMaterial);
    bulb.position.y = 0.48;
    this.antenna.add(stem, bulb);
    this.antenna.position.y = 0.66;
    this.head.add(skull, glass, faceMesh, this.antenna, this.hair, this.facialHair);
    this.head.position.y = 0.46;
    this.bot.add(this.head);

    // Sparks that orbit the bulb while thinking.
    for (let i = 0; i < 5; i++) {
      const spark = new Mesh(
        new SphereGeometry(0.07, 10, 8),
        new MeshBasicMaterial({ color: 0xffd778, toneMapped: false }),
      );
      this.sparks.push(spark);
      this.head.add(spark);
    }

    // Floating hands; the right one carries a finger and a magnifier.
    for (const hand of [this.handL, this.handR]) {
      const mitt = new Mesh(new SphereGeometry(0.2, 24, 16), ink);
      mitt.scale.set(1, 0.86, 0.9);
      hand.add(mitt);
      this.bot.add(hand);
    }
    this.finger = new Mesh(new CapsuleGeometry(0.058, 0.26, 4, 12), ink);
    this.finger.position.set(0.04, 0.24, 0);
    this.handR.add(this.finger);
    const loop = new Mesh(new TorusGeometry(0.2, 0.034, 12, 32), amber);
    const lens = new Mesh(
      new CircleGeometry(0.19, 28),
      new MeshBasicMaterial({
        color: 0xdff3ff,
        transparent: true,
        opacity: 0.32,
        side: DoubleSide,
      }),
    );
    const grip = new Mesh(new CylinderGeometry(0.035, 0.035, 0.3, 10), ink);
    grip.position.set(0, -0.36, 0);
    this.magnifier.add(loop, lens, grip);
    this.magnifier.position.set(0, 0.42, 0.05);
    this.handR.add(this.magnifier);

    // Documents that orbit the head while searching.
    const paper = new MeshBasicMaterial({
      map: documentTexture(),
      side: DoubleSide,
      toneMapped: false,
    });
    for (let i = 0; i < 4; i++) {
      const doc = new Mesh(new PlaneGeometry(0.46, 0.59), paper);
      this.docs.push(doc);
      this.bot.add(doc);
    }

    // Ground: soft shadow and the listening ring.
    this.shadow = new Mesh(
      new PlaneGeometry(2.4, 2.4),
      new MeshBasicMaterial({
        map: shadowTexture(),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -1.5;
    this.ring = new Mesh(
      new RingGeometry(0.92, 1, 48),
      new MeshBasicMaterial({
        color: 0xe0a53a,
        transparent: true,
        opacity: 0,
        side: DoubleSide,
        depthWrite: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = -1.49;
    this.scene.add(this.bot, this.shadow, this.ring);

    window.addEventListener("pointermove", this.onPointer, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);
    if ("IntersectionObserver" in window) {
      this.observer = new IntersectionObserver(([entry]) => {
        this.hidden = !entry.isIntersecting;
        if (!this.hidden) this.start();
      });
      this.observer.observe(canvas);
    }
    this.setAppearance(defaultTeacher);
    this.resize();
    this.start();
  }

  setAppearance(profile: TeacherPreferences) {
    if (!this.glasses || this.profile.eyewear !== profile.eyewear || this.profile.frameColor !== profile.frameColor) {
      const frame = frameFor(profile.eyewear, profile.frameColor);
      this.glasses = frame && {...frame, lens:new Path2D(frame.lens), detail:new Path2D(frame.detail)};
    }
    this.profile = profile;
    this.hair.setStyle(profile.hair);
    this.facialHair.setStyle(profile.facialHair);
    const palette = palettes[profile.color];
    this.shell.color.set(palette.shell);
    this.trim.color.set(palette.trim);
    this.ink.color.set(palette.ink);
    this.earMaterial.color.set(palette.ear);
    for (const [name, outfit] of Object.entries(this.outfits))
      outfit.visible = name === profile.outfit;
    if (this.reducedMotion) this.settle();
  }

  setState(state: TeacherState) {
    if (state === this.state) return;
    this.state = state;
    this.since = 0;
    this.target = { ...REST, ...POSES[state] };
    this.canvas.dataset.state = state;
    if (this.reducedMotion) this.settle();
  }

  resize() {
    const w = this.canvas.clientWidth || 200,
      h = this.canvas.clientHeight || 220;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.reducedMotion) this.settle();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener("pointermove", this.onPointer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.observer?.disconnect();
    this.scene.traverse((o) => {
      const mesh = o as Mesh;
      mesh.geometry?.dispose();
      const m = mesh.material;
      for (const material of Array.isArray(m) ? m : m ? [m] : []) {
        (material as MeshBasicMaterial).map?.dispose();
        material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private onPointer = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const x = (e.clientX - (r.left + r.width / 2)) / 420,
      y = (r.top + r.height / 2 - e.clientY) / 420;
    this.gaze.x = Math.max(-1, Math.min(1, x));
    this.gaze.y = Math.max(-1, Math.min(1, y));
  };

  private onVisibility = () => {
    if (!document.hidden) this.start();
  };

  private start() {
    if (this.reducedMotion) {
      this.settle();
      return;
    }
    cancelAnimationFrame(this.frame);
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.disposed) return;
    if (this.hidden || document.hidden) return; // resumed by start()
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** Reduced motion: jump to the state's pose and draw one still frame. */
  private settle() {
    if (this.disposed) return;
    this.pose = { ...this.target };
    this.since = 1.2;
    this.update(0);
  }

  private update(dt: number) {
    this.time += dt;
    this.since += dt;
    const t = this.time,
      s = this.since,
      state = this.state,
      p = this.pose;
    for (const key of Object.keys(p) as (keyof Pose)[])
      p[key] = damp(p[key], this.target[key], key === "open" ? 14 : 7, dt);
    this.smoothLevel = damp(this.smoothLevel, this.level(), 12, dt);
    const level = this.smoothLevel;

    // Blinking.
    this.blink -= dt;
    if (this.blink < 0) this.blink = 2.2 + Math.random() * 3.4;
    this.lid = damp(this.lid, this.blink < 0.11 ? 0 : 1, 30, dt);

    // Time-based motion layered on the eased pose.
    let yaw = p.yaw,
      pitch = p.pitch,
      roll = p.roll,
      turn = p.turn,
      lift = p.lift + Math.sin(t * 1.7) * p.bob,
      lookX = p.lookX + this.gaze.x * p.follow,
      lookY = p.lookY + this.gaze.y * p.follow,
      mouth = 0,
      lx = p.lx,
      ly = p.ly + Math.sin(t * 1.7 + 0.6) * 0.03,
      lz = p.lz,
      rx = p.rx,
      ry = p.ry + Math.sin(t * 1.7 + 1.4) * 0.03,
      // A tilted page reaches z ≈ 1.12. Leave room for the mitt (0.18)
      // behind the lens, including while entering and leaving the scan.
      rz = MathUtils.lerp(p.rz, 1.36, MathUtils.smoothstep(p.mag, 0, 0.5)),
      handRoll = 0,
      glow = p.glow;
    yaw += this.gaze.x * 0.28 * p.follow;
    pitch -= this.gaze.y * 0.16 * p.follow;

    if (state === "standby") {
      pitch += Math.sin(t * 0.8) * 0.03; // nodding off
    } else if (state === "greeting") {
      handRoll = Math.sin(s * 9) * 0.55;
      rx += Math.sin(s * 9) * 0.1;
      lift += Math.abs(Math.sin(s * 4.5)) * 0.07 * Math.exp(-s);
    } else if (state === "searching") {
      const scan = Math.sin(t * 2.3);
      lookX += scan * 0.85; // reading across the page
      yaw += scan * 0.2;
      rx += scan * 0.26; // the magnifier sweeps the documents
      ry += Math.sin(t * 4.6) * 0.05;
      ly += Math.sin(t * 3.1) * 0.04;
      glow = 0.6 + 0.6 * Math.abs(Math.sin(t * 3.2));
    } else if (state === "thinking") {
      ry += Math.max(0, Math.sin(t * 5.2)) * 0.07; // tapping the chin
      roll += Math.sin(t * 0.9) * 0.05;
      lookX += Math.sin(t * 0.7) * 0.2;
      glow = 0.35 + 0.9 * ((t * 0.45) % 1); // the bulb charges up, again and again
    } else if (state === "speaking") {
      mouth = this.mouthOpening();
      pitch += Math.sin(t * 3.1) * 0.045;
      roll += Math.sin(t * 1.3) * 0.04;
      ly += Math.sin(t * 2.6) * 0.1;
      ry += Math.sin(t * 2.6 + 1.9) * 0.12;
      lx -= Math.max(0, Math.sin(t * 1.3)) * 0.12;
      rx += Math.max(0, Math.sin(t * 1.3 + 2)) * 0.14;
    } else if (state === "listening") {
      pitch += Math.sin(t * 2.2) * 0.02 + level * 0.05; // small nods while hearing
      lift += level * 0.04;
    } else if (state === "pointing") {
      const jab = Math.max(0, Math.sin(s * 7)) * Math.exp(-s * 0.9);
      rx += jab * 0.1;
      ry += jab * 0.1;
    } else if (state === "happy") {
      const k = Math.min(1, s / 0.85);
      turn += (1 - Math.pow(1 - k, 3)) * Math.PI * 2; // one full spin
      lift += Math.abs(Math.sin(s * 6.5)) * 0.3 * Math.exp(-s * 1.4);
      handRoll = Math.sin(s * 12) * 0.3;
    } else if (state === "concerned") {
      handRoll = Math.sin(s * 5) * 0.22 * Math.exp(-s * 0.5); // wagging finger
      yaw += Math.sin(s * 5) * 0.06 * Math.exp(-s * 0.5);
    } else if (state === "error") {
      roll += Math.sin(t * 2.6) * 0.14;
      yaw += Math.cos(t * 2.6) * 0.12;
      glow = 0.4 + (Math.sin(t * 17) > 0.2 ? 0.7 : 0);
    } else if (state === "attentive") {
      pitch += Math.sin(t * 2.4) * 0.02;
    }

    this.bot.position.y = lift;
    this.bot.rotation.set(p.lean, turn, 0);
    this.head.rotation.set(pitch, yaw, roll);
    // The antenna lags behind the head and droops when drowsy.
    this.antenna.rotation.z = p.droop * 0.9 - roll * 0.8 + Math.sin(t * 2.1) * 0.04;
    this.antenna.rotation.x = -pitch * 0.6;
    this.handL.position.set(lx, ly, lz);
    this.handR.position.set(rx, ry, rz);
    this.handR.rotation.z = handRoll - p.finger * 0.5 * (state === "pointing" ? 1 : 0);
    this.handL.rotation.z = -handRoll * (state === "happy" ? 1 : 0);
    this.finger.scale.setScalar(Math.max(0.001, p.finger));
    this.magnifier.scale.setScalar(Math.max(0.001, p.mag));

    // Only unfold the pages once the magnifier has cleared their orbit.
    const pageScale = MathUtils.smoothstep(p.docs, 0.5, 1);
    this.docs.forEach((doc, i) => {
      doc.visible = pageScale > 0;
      if (!doc.visible) return;
      const a = t * 0.9 + (i * Math.PI) / 2;
      doc.position.set(
        Math.cos(a) * 1.32,
        0.5 + Math.sin(t * 1.4 + i * 1.7) * 0.22 + (i % 2 ? 0.2 : -0.12),
        Math.sin(a) * 1.0,
      );
      doc.rotation.set(Math.sin(t + i) * 0.2, -a + Math.PI / 2, Math.sin(t * 1.3 + i) * 0.15);
      doc.scale.setScalar(pageScale);
    });
    this.sparks.forEach((spark, i) => {
      const a = t * 3.2 + (i * Math.PI * 2) / this.sparks.length,
        charge = (t * 0.45) % 1,
        radius = 0.5 * (1 - charge * 0.75);
      spark.position.set(Math.cos(a) * radius, 1.14 + Math.sin(a * 2) * 0.07, Math.sin(a) * radius);
      spark.scale.setScalar(Math.max(0.001, p.sparks * (0.6 + 0.4 * Math.sin(a * 3))));
    });

    this.tint.setHex(BULB[state]);
    this.bulbColor.lerp(this.tint, dt ? 1 - Math.exp(-6 * dt) : 1);
    this.bulbMaterial.color.copy(this.bulbColor);
    this.bulbMaterial.emissive.copy(this.bulbColor);
    this.bulbMaterial.emissiveIntensity = glow;
    this.earMaterial.emissiveIntensity = p.ear * (0.35 + level * 1.6);
    for (const ear of this.ears) ear.scale.setScalar(1 + p.ear * (0.08 + level * 0.25));
    const ringMaterial = this.ring.material as MeshBasicMaterial;
    ringMaterial.opacity = p.ear * (0.25 + level * 0.6);
    this.ring.scale.setScalar(1 + level * 0.5 + Math.sin(t * 3) * 0.03);
    const height = Math.max(0, lift);
    this.shadow.scale.setScalar(1 - height * 0.5);
    (this.shadow.material as MeshBasicMaterial).opacity = 1 - height * 1.4;

    this.hair.tick(this.reducedMotion ? 0 : t);
    this.facialHair.tick(this.reducedMotion ? 0 : t);
    this.drawFace(lookX, lookY, mouth, p);
    this.renderer.render(this.scene, this.camera);
    if (!this.canvas.dataset.ready) this.canvas.dataset.ready = "1";
  }

  private drawFace(lookX: number, lookY: number, mouth: number, p: Pose) {
    const g = this.face.getContext("2d")!,
      state = this.state,
      t = this.time,
      glow = palettes[this.profile.color].glow,
      light = this.profile.color === "Sage" ? "#9dffb0" : glow,
      face = this.profile.face,
      dark = "#10221a";
    g.clearRect(0, 0, 512, 340);
    g.lineCap = "round";
    g.lineJoin = "round";
    const open = Math.max(0.04, p.open * this.lid),
      arcEyes = state === "happy" || state === "greeting",
      dizzy = state === "error";
    for (const side of [-1, 1]) {
      const cx = 256 + side * 104,
        cy = 138;
      g.strokeStyle = glow;
      g.fillStyle = glow;
      g.shadowColor = light;
      g.shadowBlur = 18;
      if (arcEyes) {
        g.lineWidth = 15;
        g.beginPath();
        g.arc(cx, cy + 24, 48, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
      } else if (dizzy) {
        g.lineWidth = 11;
        g.beginPath();
        for (let a = 0; a < Math.PI * 4.4; a += 0.2) {
          const r = 5 + a * 3.6,
            x = cx + Math.cos(a + t * 5 * side) * r,
            y = cy + Math.sin(a + t * 5 * side) * r;
          if (a) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
      } else {
        g.beginPath();
        const h = 62 * Math.min(open, 1.2);
        if (face === "Pixel") {
          g.roundRect(cx - 52, cy - h, 104, h * 2, 10);
        } else if (face === "Spark") {
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            const radius = i % 2 ? 0.62 : 1;
            g.lineTo(cx + 68 * radius * Math.cos(angle), cy + h * radius * Math.sin(angle));
          }
          g.closePath();
        } else {
          g.ellipse(cx, cy, 54, h, 0, 0, Math.PI * 2);
        }
        g.fill();
        g.shadowBlur = 0;
        if (open > 0.3) {
          const px = cx + lookX * 21,
            py = cy - lookY * 21 * Math.min(1, open);
          g.fillStyle = dark;
          g.beginPath();
          if (face === "Pixel") g.rect(px - 23, py - 23, 46, 46);
          else g.arc(px, py, face === "Spark" ? 20 : 25, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "#fff";
          g.beginPath();
          g.arc(px + 9, py - 10, 7.5, 0, Math.PI * 2);
          g.fill();
        }
        if (p.open < 0.6) {
          // A heavy lid for the drowsy look: erase the top of the eye.
          g.globalCompositeOperation = "destination-out";
          g.fillRect(cx - 70, cy - 80, 140, 80 - 62 * open + 10);
          g.globalCompositeOperation = "source-over";
        }
      }
      g.shadowBlur = 0;
      // Brow: the inner end drops when focused or worried, both lift when
      // surprised, and one stays raised when concerned.
      const base = 46 + (p.brow < 0 ? p.brow * 14 : 0);
      let inner = base + Math.max(0, p.brow) * 16,
        outer = base;
      if (state === "concerned" && side === 1) {
        inner = base - 14;
        outer = base - 8;
      }
      g.strokeStyle = glow;
      g.lineWidth = 9;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.moveTo(cx - side * 40, inner);
      g.lineTo(cx + side * 40, outer);
      g.stroke();
      g.globalAlpha = 1;
      if (p.blush > 0.02) {
        g.fillStyle = "rgba(255,150,130," + 0.55 * p.blush + ")";
        g.beginPath();
        g.ellipse(cx + side * 44, 226, 28, 14, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    const opacity = this.profile.eyewear === "Auto" ? p.glasses : 1;
    if (this.glasses && opacity > 0.02) {
      const {color, tint, lens, detail} = this.glasses;
      g.save();
      g.translate(256, 137);
      g.globalAlpha = opacity;
      g.strokeStyle = g.shadowColor = color;
      g.fillStyle = tint;
      g.shadowBlur = 7;
      g.lineWidth = 10;
      for (let i = 0; i < 2; i++) {
        g.fill(lens);
        g.stroke(lens);
        g.stroke(detail);
        g.scale(-1, 1);
      }
      g.restore();
    }
    // Mouth.
    g.strokeStyle = glow;
    g.fillStyle = glow;
    g.lineWidth = 11;
    g.shadowColor = light;
    g.shadowBlur = 12;
    const my = 268;
    g.beginPath();
    if (mouth > 0.02) {
      g.ellipse(256, my, 34 - mouth * 6, 5 + mouth * 26, 0, 0, Math.PI * 2);
      g.fill();
    } else if (state === "thinking") {
      for (let x = -34; x <= 34; x += 4) {
        const y = my + Math.sin(x / 9 + t * 4) * 6;
        if (x === -34) g.moveTo(256 + x, y);
        else g.lineTo(256 + x, y);
      }
      g.stroke();
    } else if (dizzy) {
      g.moveTo(216, my + 6);
      g.lineTo(236, my - 8);
      g.lineTo(256, my + 6);
      g.lineTo(276, my - 8);
      g.lineTo(296, my + 6);
      g.stroke();
    } else {
      g.moveTo(256 - 46, my - p.smile * 8);
      g.quadraticCurveTo(256, my + p.smile * 38, 256 + 46, my - p.smile * 8);
      g.stroke();
    }
    g.shadowBlur = 0;
    this.faceTexture.needsUpdate = true;
  }
}
