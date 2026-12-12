import { useEffect, useRef, useState } from "react";
import { getShopVoiceUrl } from "../utils/api";

function formatDuration(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ShopVoiceBanner({ shopId, voice, compact = false }) {
  const audioRef = useRef(null);
  const lastHandledIdRef = useRef(null);
  const [needsTap, setNeedsTap] = useState(false);

  const src = getShopVoiceUrl(shopId, voice?.id);

  useEffect(() => {
    if (!voice?.id || !src) return;
    if (lastHandledIdRef.current === voice.id) return;
    lastHandledIdRef.current = voice.id;
    setNeedsTap(false);

    const el = audioRef.current;
    if (!el) return;

    const attemptPlay = async () => {
      try {
        await el.play();
        setNeedsTap(false);
      } catch {
        setNeedsTap(true);
      }
    };
    attemptPlay();
  }, [voice?.id, src]);

  if (!voice?.id || !src) return null;

  const sentLabel = voice.sentAt
    ? new Date(voice.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <div
      role="region"
      aria-label="Voice message from admin"
      className={
        compact
          ? "w-full rounded-md bg-light-primary-container/20 border border-light-primary/30 p-3 text-left space-y-2"
          : "bg-light-secondary-container/60 border-b border-light-outline-variant/60 text-light-on-surface px-4 py-2.5 flex flex-wrap items-center justify-center gap-3 shadow-xs"
      }
    >
      <div className="flex items-center gap-2 text-label-md font-label text-light-primary">
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          graphic_eq
        </span>
        <span>Voice Message</span>
        {voice.durationSec > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant text-label-sm font-mono text-light-on-surface-variant">
            {formatDuration(voice.durationSec)}
          </span>
        )}
        {sentLabel && (
          <span className="text-body-sm text-light-on-surface-variant">· {sentLabel}</span>
        )}
      </div>

      <div className={compact ? "flex items-center gap-2" : "flex items-center gap-2"}>
        <audio
          ref={audioRef}
          key={voice.id}
          src={src}
          controls
          preload="auto"
          onPlay={() => setNeedsTap(false)}
          className={compact ? "w-full h-9" : "h-9 max-w-[280px] sm:max-w-[340px]"}
        />
        {needsTap && (
          <button
            type="button"
            onClick={() => {
              audioRef.current?.play().then(() => setNeedsTap(false)).catch(() => {});
            }}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              play_arrow
            </span>
            <span>Play</span>
          </button>
        )}
      </div>
    </div>
  );
}
