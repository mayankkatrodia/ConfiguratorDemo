import type * as THREE from 'three/webgpu';

// Sample-based engine, as console racers do it (web.dev "The Sounds of Racer"):
// a start-up one-shot hands over to an idle loop; throttle raises RPM, which
// pitches both loops and equal-power crossfades idle into an on-load loop.
// The engine is an HRTF source at the exhaust; the room is a convolution reverb.
type Clips = { start: AudioBuffer; idle: AudioBuffer; load: AudioBuffer };
const trim = { m4: 1, v4: 0.42 }; // the Ducati recording is ~7.5 dB hotter
const rooms: Record<string, { decay: number; wet: number }> = {
  studio: { decay: 1.6, wet: 0.32 }, night: { decay: 1.6, wet: 0.28 },
  lot: { decay: 0.45, wet: 0.07 }, sunset: { decay: 0.6, wet: 0.09 },
};

let ctx: AudioContext | undefined;
let out: GainNode, dry: GainNode, wet: GainNode, verb: ConvolverNode, panner: PannerNode, tone: BiquadFilterNode;
let ambience: { gain: GainNode; filter: BiquadFilterNode } | undefined;
const cache = new Map<string, Promise<Clips>>();
let running: { idle: AudioBufferSourceNode; load: AudioBufferSourceNode; gi: GainNode; gl: GainNode; level: GainNode; sources: AudioScheduledSourceNode[] } | undefined;
let rpm = 0, throttle = false, room = 'studio';

function setup() {
  ctx = new AudioContext({ latencyHint: 'interactive' });
  out = ctx.createGain();
  out.gain.value = 1.6;
  // Gentle bus limiter: revs can be loud without clipping on phone speakers.
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, knee: 6, ratio: 8, attack: 0.003, release: 0.15 });
  out.connect(limiter).connect(ctx.destination);
  dry = ctx.createGain();
  wet = ctx.createGain();
  verb = ctx.createConvolver();
  dry.connect(out);
  verb.connect(wet).connect(out);
  tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.4;
  panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 2.5, rolloffFactor: 0.7 });
  tone.connect(panner);
  panner.connect(dry);
  panner.connect(verb);
  // Room tone / wind: very quiet filtered noise, so silence between revs isn't digital silence.
  const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = noise.getChannelData(0);
  for (let i = 0, b = 0; i < d.length; i++) d[i] = b = b * 0.985 + (Math.random() * 2 - 1) * 0.15; // brown-ish
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  ambience = { gain: ctx.createGain(), filter: ctx.createBiquadFilter() };
  ambience.filter.type = 'lowpass';
  src.connect(ambience.filter).connect(ambience.gain).connect(out);
  ambience.gain.gain.value = 0;
  src.start();
}

// Equal-power crossfade of the tail into the head, so any cut loops without a click.
function loopable(b: AudioBuffer, fade = 0.3) {
  const f = Math.floor(fade * b.sampleRate), n = b.length - f;
  const o = ctx!.createBuffer(b.numberOfChannels, n, b.sampleRate);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const src = b.getChannelData(c), dst = o.getChannelData(c);
    dst.set(src.subarray(0, n));
    for (let i = 0; i < f; i++) {
      const t = i / f;
      dst[i] = src[i] * Math.sin(t * Math.PI / 2) + src[n + i] * Math.cos(t * Math.PI / 2);
    }
  }
  return o;
}

function impulse(seconds: number) {
  const len = Math.floor(seconds * ctx!.sampleRate), ir = ctx!.createBuffer(2, len, ctx!.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 90 ? i / 90 : 1);
  }
  return ir;
}

function clips(id: 'm4' | 'v4') {
  if (!cache.has(id)) cache.set(id, (async () => {
    const get = async (n: string) => ctx!.decodeAudioData(await (await fetch(`audio/${id}-${n}.mp3`)).arrayBuffer());
    const [start, idle, load] = await Promise.all([get('start'), get('idle'), get('load')]);
    return { start, idle: loopable(idle), load: loopable(load, 0.25) };
  })());
  return cache.get(id)!;
}

export function setRoom(id: string) {
  room = id;
  if (!ctx) return;
  const r = rooms[id] ?? rooms.studio, t = ctx.currentTime;
  verb.buffer = impulse(r.decay);
  wet.gain.setTargetAtTime(r.wet, t, 0.1);
  dry.gain.setTargetAtTime(1 - r.wet * 0.5, t, 0.1);
  const outdoor = id === 'lot' || id === 'sunset';
  ambience!.filter.frequency.value = outdoor ? 700 : 180;
  ambience!.gain.gain.setTargetAtTime(running ? (outdoor ? 0.05 : 0.025) : 0, t, 0.6);
}

/** Starts the engine: crank/start-up, then idle. Resolves once it is running. */
export async function startEngine(bike: boolean) {
  if (!ctx) setup();
  await ctx!.resume();
  stopEngine();
  const id = bike ? 'v4' : 'm4', c = await clips(id), t = ctx!.currentTime + 0.03;
  const level = ctx!.createGain(), gi = ctx!.createGain(), gl = ctx!.createGain();
  level.gain.value = trim[id];
  level.connect(tone);
  const one = ctx!.createBufferSource();
  one.buffer = c.start;
  one.connect(level);
  one.start(t);
  const loop = (b: AudioBuffer, g: GainNode) => {
    const s = ctx!.createBufferSource();
    s.buffer = b;
    s.loop = true;
    s.connect(g).connect(level);
    return s;
  };
  const idle = loop(c.idle, gi), load = loop(c.load, gl);
  // Idle takes over during the last half second of the start-up clip.
  const handover = t + c.start.duration - 0.5;
  gi.gain.setValueAtTime(0, t);
  gi.gain.setValueAtTime(0, handover);
  gi.gain.linearRampToValueAtTime(1, handover + 0.5);
  gl.gain.value = 0;
  idle.start(handover);
  load.start(handover, Math.random() * c.load.duration);
  rpm = 0;
  throttle = false;
  running = { idle, load, gi, gl, level, sources: [one, idle, load] };
  setRoom(room);
}

export function stopEngine() {
  if (!running || !ctx) return;
  const r = running, t = ctx.currentTime;
  running = undefined;
  r.level.gain.setTargetAtTime(0, t, 0.08);
  for (const s of r.sources) try { s.stop(t + 0.5); } catch { /* not started yet */ }
  ambience?.gain.gain.setTargetAtTime(0, t, 0.3);
}

export const engineRunning = () => !!running;
export function setThrottle(on: boolean) { throttle = on; }

/** Per frame: RPM dynamics, and the listener follows the camera. */
export function updateEngine(dt: number, camera: THREE.Camera, exhaust: THREE.Vector3) {
  if (!running || !ctx) return;
  // Revs climb under load faster than they fall back to idle.
  rpm += throttle ? (1 - rpm) * Math.min(1, dt * 2.4) : -rpm * Math.min(1, dt * 1.5);
  const t = ctx.currentTime, k = 0.03;
  const x = Math.min(1, Math.max(0, (rpm - 0.08) / 0.55));
  running.gi.gain.setTargetAtTime(Math.cos(x * Math.PI / 2), t, k);
  running.gl.gain.setTargetAtTime(Math.sin(x * Math.PI / 2) * (0.8 + 0.5 * rpm), t, k);
  running.idle.playbackRate.setTargetAtTime(1 + rpm * 1.5, t, k);
  running.load.playbackRate.setTargetAtTime(0.82 + rpm * 0.75, t, k);
  tone.frequency.setTargetAtTime(2400 + rpm * 12000, t, k);

  const l = ctx.listener, p = camera.position, e = camera.matrixWorld.elements;
  if (l.positionX) {
    l.positionX.setTargetAtTime(p.x, t, k); l.positionY.setTargetAtTime(p.y, t, k); l.positionZ.setTargetAtTime(p.z, t, k);
    l.forwardX.setTargetAtTime(-e[8], t, k); l.forwardY.setTargetAtTime(-e[9], t, k); l.forwardZ.setTargetAtTime(-e[10], t, k);
    l.upX.setTargetAtTime(e[4], t, k); l.upY.setTargetAtTime(e[5], t, k); l.upZ.setTargetAtTime(e[6], t, k);
  } else { // Firefox before AudioParam listener support
    l.setPosition(p.x, p.y, p.z);
    l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
  }
  panner.positionX.setTargetAtTime(exhaust.x, t, k);
  panner.positionY.setTargetAtTime(exhaust.y, t, k);
  panner.positionZ.setTargetAtTime(exhaust.z, t, k);
}
