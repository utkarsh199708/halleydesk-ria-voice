/* Local-only VAD backend selection. Silero's model and the WebRTC fallback
   are both shipped by locked npm dependencies and run in this process. */
import { createClassifierVad, type ClassifierVadOptions } from './classifier-vad.js';
import { createVad as createEnergyVad, type Vad } from './vad.js';

export type VadBackend = 'silero' | 'webrtc' | 'energy';

export interface LocalVadOptions extends ClassifierVadOptions {
  startThreshold: number;
  endThreshold: number;
  /** dBFS threshold for the final energy-only fallback */
  thresholdDb?: number;
  webRtcMode?: 0 | 1 | 2 | 3;
}
export interface LocalVadResult {
  vad: Vad;
  backend: VadBackend;
  fallbackReason?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toFloat32(frame: Buffer): Float32Array {
  const samples = new Float32Array(frame.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = frame.readInt16LE(i * 2) / 32768;
  return samples;
}

/* Building a model parses and optimizes the network on the event loop (hundreds of ms), which
   would stall the audio of every call in progress. Finished calls hand theirs on instead. Only the
   per-frame probability is read, so a model does not depend on any call's thresholds. */
type SileroModel = import('@fluidinference/fluidvad').FluidVad;
const idleModels: SileroModel[] = [];
const MAX_IDLE_MODELS = 8;

async function createSileroVad(options: LocalVadOptions): Promise<Vad> {
  const { createVad: createSileroModel } = await import('@fluidinference/fluidvad');
  const model = idleModels.pop() ?? await createSileroModel();
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    if (idleModels.length < MAX_IDLE_MODELS) { model.reset(); idleModels.push(model); }
    else model.free();
  };
  return createClassifierVad({ ...options, frameMs: 32 }, (frame, continuing) => {
    if (released) return false;
    // The supported model consumes one 512-sample, 32 ms frame at 16 kHz.
    model.push(toFloat32(frame));
    const threshold = continuing ? options.endThreshold : options.startThreshold;
    return model.lastProbability >= threshold;
  }, {
    reset: () => { if (!released) model.reset(); },
    close: release,
  });
}

async function createWebRtcVad(options: LocalVadOptions): Promise<Vad> {
  const { default: loadFvad } = await import('@echogarden/fvad-wasm');
  const wasm = await loadFvad();
  const vadHandle = wasm._fvad_new();
  if (vadHandle === 0) throw new Error('WebRTC VAD allocation failed');
  const mode = options.webRtcMode ?? 2;
  if (wasm._fvad_set_mode(vadHandle, mode) !== 0 || wasm._fvad_set_sample_rate(vadHandle, 16000) !== 0) {
    wasm._fvad_free(vadHandle);
    throw new Error('WebRTC VAD rejected its mode or sample rate');
  }
  const samplesPerFrame = 480; // WebRTC accepts 10, 20, or 30 ms; use 30 ms at 16 kHz.
  const frameHandle = wasm._malloc(samplesPerFrame * 2);
  if (frameHandle === 0) {
    wasm._fvad_free(vadHandle);
    throw new Error('WebRTC VAD frame allocation failed');
  }

  const reset = (): void => {
    wasm._fvad_reset(vadHandle);
    wasm._fvad_set_mode(vadHandle, mode);
    wasm._fvad_set_sample_rate(vadHandle, 16000);
  };
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    wasm._fvad_free(vadHandle);
    wasm._free(frameHandle);
  };

  return createClassifierVad({ ...options, frameMs: 30 }, (frame) => {
    if (closed) return false;
    const samples = new Int16Array(samplesPerFrame);
    for (let i = 0; i < samplesPerFrame; i++) samples[i] = frame.readInt16LE(i * 2);
    wasm.HEAP16.set(samples, frameHandle >>> 1);
    const decision = wasm._fvad_process(vadHandle, frameHandle, samplesPerFrame);
    if (decision < 0) throw new Error('WebRTC VAD rejected a 30 ms PCM16 frame');
    return decision === 1;
  }, { reset, close });
}

function createEnergyFallback(options: LocalVadOptions): Vad {
  return createEnergyVad({
    format: options.format,
    frameMs: 32,
    startMs: options.startMs,
    hangMs: options.hangMs,
    preRollMs: options.preRollMs,
    maxUtteranceMs: options.maxUtteranceMs,
    ...(options.thresholdDb !== undefined ? { thresholdDb: options.thresholdDb } : {}),
  });
}

export async function createLocalVad(options: LocalVadOptions): Promise<LocalVadResult> {
  try {
    return { vad: await createSileroVad(options), backend: 'silero' };
  } catch (sileroError) {
    const reason = `Silero initialization failed: ${errorMessage(sileroError)}`;
    try {
      return { vad: await createWebRtcVad(options), backend: 'webrtc', fallbackReason: reason };
    } catch (webrtcError) {
      return {
        vad: createEnergyFallback(options),
        backend: 'energy',
        fallbackReason: `${reason}; WebRTC initialization failed: ${errorMessage(webrtcError)}`,
      };
    }
  }
}
