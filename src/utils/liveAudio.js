export const LIVE_SAMPLE_RATE = 16000;
const PACKET_SAMPLES = 1600; // 100ms at 16kHz (3,200 bytes Int16 PCM)

const WORKLET_CODE = `
class FolioPcmProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const copy = new Float32Array(input[0]);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor("folio-pcm-processor", FolioPcmProcessor);
`;

function downsampleFloat32ToInt16(float32, inputRate, targetRate = LIVE_SAMPLE_RATE) {
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.floor(float32.length / ratio));
  const out = new Int16Array(outLength);
  let sumSq = 0;

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(float32.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += float32[j];
      count += 1;
    }
    const sample = count > 0 ? sum / count : 0;
    sumSq += sample * sample;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const rms = Math.min(1, Math.sqrt(sumSq / outLength) * 3.5);
  return { pcm: out, rms };
}

export function arrayBufferToBase64(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function int16BytesToFloat32(arrayBuffer) {
  const byteLength = arrayBuffer.byteLength - (arrayBuffer.byteLength % 2);
  const sampleCount = byteLength / 2;
  const view = new DataView(arrayBuffer);
  const float32 = new Float32Array(sampleCount);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const val = view.getInt16(i * 2, true) / 32768;
    float32[i] = val;
    sumSq += val * val;
  }
  const rms = sampleCount > 0 ? Math.min(1, Math.sqrt(sumSq / sampleCount) * 3.5) : 0;
  return { float32, rms };
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const byteLen = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Call synchronously inside user click/tap handler before any await.
 */
export function prepareMicCaptureSync() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const resumePromise = ctx.state === "suspended" ? ctx.resume().catch(() => {}) : Promise.resolve();
  const mediaPromise = navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });
  return { ctx, resumePromise, mediaPromise };
}

export async function startMicCapture(prepped, { onBinaryChunk, onLevel }) {
  const { ctx, resumePromise, mediaPromise } = prepped;
  let stream;
  try {
    stream = await mediaPromise;
    await resumePromise;
  } catch (err) {
    try {
      await ctx.close();
    } catch {
    }
    throw err;
  }

  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
    }
  }

  const source = ctx.createMediaStreamSource(stream);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  let pending = new Int16Array(0);
  let stopped = false;

  const pushInputSamples = (float32Samples) => {
    if (stopped) return;
    const { pcm, rms } = downsampleFloat32ToInt16(float32Samples, ctx.sampleRate, LIVE_SAMPLE_RATE);
    onLevel?.(rms);

    const merged = new Int16Array(pending.length + pcm.length);
    merged.set(pending, 0);
    merged.set(pcm, pending.length);
    pending = merged;

    while (pending.length >= PACKET_SAMPLES) {
      const slice = pending.slice(0, PACKET_SAMPLES);
      pending = pending.subarray(PACKET_SAMPLES);
      onBinaryChunk?.(slice.buffer, rms);
    }
  };

  let captureNode = null;
  let usedWorklet = false;

  if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
    let workletUrl = "";
    try {
      const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
      workletUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(workletUrl);
      const workletNode = new AudioWorkletNode(ctx, "folio-pcm-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1
      });
      workletNode.port.onmessage = (evt) => {
        if (evt.data instanceof Float32Array) {
          pushInputSamples(evt.data);
        }
      };
      source.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(ctx.destination);
      captureNode = workletNode;
      usedWorklet = true;
    } catch {
    } finally {
      if (workletUrl) URL.revokeObjectURL(workletUrl);
    }
  }

  if (!usedWorklet) {
    const processor = ctx.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = (evt) => {
      pushInputSamples(evt.inputBuffer.getChannelData(0));
    };
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    captureNode = processor;
  }

  // Retain strong references so Chromium never GC-collects live audio nodes
  const retainedNodes = [source, captureNode, silentGain];

  return {
    sampleRate: LIVE_SAMPLE_RATE,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      for (const n of retainedNodes) {
        try {
          if (n?.port) n.port.onmessage = null;
          n?.disconnect?.();
        } catch {
        }
      }
      stream.getTracks().forEach((t) => t.stop());
      try {
        await ctx.close();
      } catch {
      }
    }
  };
}

export function createLiveAudioPlayer({ onNeedsTapChange, onLevel } = {}) {
  let ctx = null;
  let gainNode = null;
  let nextPlayTime = 0;
  let muted = false;
  let suspendedQueue = [];

  const ensureContext = () => {
    if (!ctx || ctx.state === "closed") {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      gainNode = ctx.createGain();
      gainNode.gain.value = muted ? 0 : 1;
      gainNode.connect(ctx.destination);
      nextPlayTime = 0;
    }
    return ctx;
  };

  const scheduleSamples = (audioCtx, samples, sampleRate) => {
    if (!samples.length) return;
    const buffer = audioCtx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(gainNode);

    const now = audioCtx.currentTime;
    const TARGET_LEAD = 0.12;
    if (nextPlayTime === 0 || nextPlayTime < now - 0.02 || nextPlayTime > now + 1.0) {
      nextPlayTime = now + TARGET_LEAD;
    }
    src.start(nextPlayTime);
    nextPlayTime += buffer.duration;
  };

  const flushSuspendedQueue = (audioCtx) => {
    if (audioCtx.state !== "running" || suspendedQueue.length === 0) return;
    const items = suspendedQueue;
    suspendedQueue = [];
    for (const item of items) {
      scheduleSamples(audioCtx, item.samples, item.sampleRate);
    }
  };

  const unlock = () => {
    const audioCtx = ensureContext();
    if (audioCtx.state === "running") {
      onNeedsTapChange?.(false);
      flushSuspendedQueue(audioCtx);
      return Promise.resolve(true);
    }
    return audioCtx
      .resume()
      .then(() => {
        const running = audioCtx.state === "running";
        onNeedsTapChange?.(!running);
        if (running) flushSuspendedQueue(audioCtx);
        return running;
      })
      .catch(() => {
        onNeedsTapChange?.(true);
        return false;
      });
  };

  const enqueueSamples = (samples, rms, sampleRate = LIVE_SAMPLE_RATE) => {
    onLevel?.(rms);
    const audioCtx = ensureContext();
    if (audioCtx.state !== "running") {
      suspendedQueue.push({ samples, sampleRate });
      if (suspendedQueue.length > 15) {
        suspendedQueue.shift();
      }
      onNeedsTapChange?.(true);
      audioCtx
        .resume()
        .then(() => {
          if (audioCtx.state === "running") {
            onNeedsTapChange?.(false);
            flushSuspendedQueue(audioCtx);
          }
        })
        .catch(() => {});
      return;
    }

    onNeedsTapChange?.(false);
    scheduleSamples(audioCtx, samples, sampleRate);
  };

  const enqueuePcmBuffer = (arrayBuffer, sampleRate = LIVE_SAMPLE_RATE) => {
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 2) return;
    const { float32, rms } = int16BytesToFloat32(arrayBuffer);
    enqueueSamples(float32, rms, sampleRate);
  };

  const enqueuePcmBase64 = (pcmBase64, sampleRate = LIVE_SAMPLE_RATE) => {
    if (!pcmBase64) return;
    const buf = base64ToArrayBuffer(pcmBase64);
    enqueuePcmBuffer(buf, sampleRate);
  };

  const setMuted = (nextMuted) => {
    muted = Boolean(nextMuted);
    if (gainNode && ctx && ctx.state !== "closed") {
      gainNode.gain.value = muted ? 0 : 1;
    }
  };

  const resetSchedule = () => {
    nextPlayTime = 0;
    suspendedQueue = [];
  };

  const destroy = async () => {
    nextPlayTime = 0;
    suspendedQueue = [];
    if (ctx && ctx.state !== "closed") {
      try {
        await ctx.close();
      } catch {
      }
    }
    ctx = null;
    gainNode = null;
  };

  return {
    unlock,
    enqueuePcmBuffer,
    enqueuePcmBase64,
    setMuted,
    resetSchedule,
    destroy
  };
}
