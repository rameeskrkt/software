export const LIVE_SAMPLE_RATE = 16000;

function downsampleToInt16(float32, inputRate, targetRate = LIVE_SAMPLE_RATE) {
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

function int16ToBase64(int16Array) {
  const bytes = new Uint8Array(int16Array.buffer, int16Array.byteOffset, int16Array.byteLength);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32(base64) {
  const binary = atob(base64);
  const byteLen = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export async function createLiveMicStreamer({ onChunk, onLevel }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === "suspended") {
    await ctx.resume();
  }

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(2048, 1, 1);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  // Batch ~2800 samples at 16kHz (~175ms per packet) for smooth real-time streaming
  const PACKET_SAMPLES = 2800;
  let pending = new Int16Array(0);
  let stopped = false;

  processor.onaudioprocess = (evt) => {
    if (stopped) return;
    const input = evt.inputBuffer.getChannelData(0);
    const { pcm, rms } = downsampleToInt16(input, ctx.sampleRate, LIVE_SAMPLE_RATE);
    onLevel?.(rms);

    const merged = new Int16Array(pending.length + pcm.length);
    merged.set(pending, 0);
    merged.set(pcm, pending.length);
    pending = merged;

    if (pending.length >= PACKET_SAMPLES) {
      const slice = pending.subarray(0, PACKET_SAMPLES);
      pending = pending.subarray(PACKET_SAMPLES);
      onChunk?.(int16ToBase64(slice), rms);
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  return {
    sampleRate: LIVE_SAMPLE_RATE,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        processor.disconnect();
        source.disconnect();
        silentGain.disconnect();
      } catch {
      }
      stream.getTracks().forEach((t) => t.stop());
      try {
        await ctx.close();
      } catch {
      }
    }
  };
}

export function createLiveAudioPlayer({ onNeedsTapChange } = {}) {
  let ctx = null;
  let gainNode = null;
  let nextPlayTime = 0;
  let muted = false;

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

  const syncState = async () => {
    const audioCtx = ensureContext();
    if (audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch {
      }
    }
    onNeedsTapChange?.(audioCtx.state !== "running");
    return audioCtx.state === "running";
  };

  const enqueuePcm = async (pcmBase64, sampleRate = LIVE_SAMPLE_RATE) => {
    if (!pcmBase64) return;
    const audioCtx = ensureContext();
    if (audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch {
      }
    }
    const isRunning = audioCtx.state === "running";
    onNeedsTapChange?.(!isRunning);
    if (!isRunning) return;

    const samples = base64ToFloat32(pcmBase64);
    if (!samples.length) return;

    const buffer = audioCtx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(gainNode);

    const now = audioCtx.currentTime;
    if (nextPlayTime < now || nextPlayTime > now + 0.8) {
      nextPlayTime = now + 0.05;
    }
    src.start(nextPlayTime);
    nextPlayTime += buffer.duration;
  };

  const setMuted = (nextMuted) => {
    muted = Boolean(nextMuted);
    if (gainNode && ctx && ctx.state !== "closed") {
      gainNode.gain.value = muted ? 0 : 1;
    }
  };

  const resetSchedule = () => {
    nextPlayTime = 0;
  };

  const destroy = async () => {
    nextPlayTime = 0;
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
    unlock: syncState,
    enqueuePcm,
    setMuted,
    resetSchedule,
    destroy
  };
}
