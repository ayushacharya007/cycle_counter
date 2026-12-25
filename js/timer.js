/**
 * Timestamp-accurate wash timer engine and Web Audio completion chime.
 */

export function startTimerState({ minutes, label = "", now = Date.now() }) {
  const safeMin = Math.max(1, Math.min(720, Number.parseInt(minutes, 10) || 45));
  const durationSec = safeMin * 60;
  return {
    status: "running",
    durationSec,
    remainingSec: durationSec,
    endAt: now + durationSec * 1000,
    label: String(label || `${safeMin}m Wash`).slice(0, 24)
  };
}

export function pauseTimerState(timer, now = Date.now()) {
  if (!timer || timer.status !== "running") return timer;
  const remainingSec = Math.max(0, Math.ceil(((timer.endAt || now) - now) / 1000));
  return {
    ...timer,
    status: "paused",
    remainingSec,
    endAt: null
  };
}

export function resumeTimerState(timer, now = Date.now()) {
  if (!timer || timer.status !== "paused") return timer;
  const remainingSec = Math.max(1, timer.remainingSec || 60);
  return {
    ...timer,
    status: "running",
    remainingSec,
    endAt: now + remainingSec * 1000
  };
}

export function extendTimerState(timer, addMinutes = 5, now = Date.now()) {
  if (!timer || timer.status === "idle") return timer;
  const addSec = Math.max(1, Number.parseInt(addMinutes, 10) || 5) * 60;
  if (timer.status === "running") {
    const currentRem = Math.max(0, Math.ceil(((timer.endAt || now) - now) / 1000));
    const nextRem = currentRem + addSec;
    return {
      ...timer,
      durationSec: Math.max(timer.durationSec, nextRem),
      remainingSec: nextRem,
      endAt: now + nextRem * 1000
    };
  }
  const nextRem = (timer.remainingSec || 0) + addSec;
  return {
    ...timer,
    status: "paused",
    durationSec: Math.max(timer.durationSec, nextRem),
    remainingSec: nextRem,
    endAt: null
  };
}

export function stopTimerState() {
  return {
    status: "idle",
    durationSec: 0,
    remainingSec: 0,
    endAt: null,
    label: ""
  };
}

export function getTimerSnapshot(timer, now = Date.now()) {
  if (!timer || timer.status === "idle") {
    return {
      status: "idle",
      remainingSec: 0,
      totalSec: 0,
      progressPct: 0,
      endAt: null,
      label: ""
    };
  }

  const totalSec = Math.max(1, timer.durationSec || 1);
  if (timer.status === "paused") {
    const rem = Math.max(0, timer.remainingSec || 0);
    const progressPct = Math.min(100, Math.max(0, ((totalSec - rem) / totalSec) * 100));
    return {
      status: "paused",
      remainingSec: rem,
      totalSec,
      progressPct,
      endAt: null,
      label: timer.label || "Wash Timer"
    };
  }

  if (timer.status === "completed") {
    return {
      status: "completed",
      remainingSec: 0,
      totalSec,
      progressPct: 100,
      endAt: timer.endAt,
      label: timer.label || "Wash Timer"
    };
  }

  const remainingMs = (timer.endAt || now) - now;
  if (remainingMs <= 0) {
    return {
      status: "completed",
      remainingSec: 0,
      totalSec,
      progressPct: 100,
      endAt: timer.endAt,
      label: timer.label || "Wash Timer"
    };
  }

  const remainingSec = Math.ceil(remainingMs / 1000);
  const progressPct = Math.min(100, Math.max(0, ((totalSec - remainingSec) / totalSec) * 100));
  return {
    status: "running",
    remainingSec,
    totalSec,
    progressPct,
    endAt: timer.endAt,
    label: timer.label || "Wash Timer"
  };
}

export function formatDurationClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatPresetMinutes(minutes) {
  const m = Math.max(1, Number.parseInt(minutes, 10) || 0);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

export function durationPartsToMinutes(hours, minutes) {
  const hourValue = Number(hours);
  const minuteValue = Number(minutes);
  if (
    !Number.isInteger(hourValue) ||
    !Number.isInteger(minuteValue) ||
    hourValue < 0 ||
    hourValue > 12 ||
    minuteValue < 0 ||
    minuteValue > 59
  ) {
    return 0;
  }
  const totalMinutes = hourValue * 60 + minuteValue;
  return totalMinutes <= 720 ? totalMinutes : 0;
}

export function buildAppleTimerShortcutUrl(minutes, applianceId = "geyser") {
  const params = new URLSearchParams();
  const applianceName = applianceId === "washer" ? "Washer" : "Geyser";
  params.set("name", `CycleCare ${applianceName} Alarm`);
  params.set("input", "text");
  params.set("text", String(minutes));
  return `shortcuts://run-shortcut?${params.toString()}`;
}

export function playCompletionChime() {
  try {
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    const start = ctx.currentTime + 0.04;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, start + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, start + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.14 + 0.38);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + idx * 0.14);
      osc.stop(start + idx * 0.14 + 0.4);
    });
    return true;
  } catch {
    return false;
  }
}
