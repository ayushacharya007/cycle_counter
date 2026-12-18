/**
 * CycleCare multi-appliance state, v1->v2 migration, persistence, threshold evaluation, and URL action helpers.
 * Pure functions are exported so they can be tested without a browser DOM.
 */

import { CARE_CATEGORIES, CURRENCIES } from "./care.js";

export const STORAGE_KEY = "cyclecare.state.v1";
export const DEFAULT_FALLBACK_URL = "https://ayushacharya007.github.io/cycle_counter/";

export const APPLIANCE_CONFIGS = {
  washer: {
    id: "washer",
    kind: "washer",
    defaultName: "My Washer",
    shortLabel: "Washer",
    unitSingular: "cycle",
    unitPlural: "cycles",
    runVerb: "Wash",
    logCta: "Log Wash Cycle",
    serviceVerb: "Descale",
    servicePast: "Descaled",
    serviceButton: "Mark Descaled",
    timerTitle: "Wash Timer",
    timerSubtitle: "Track different cycle durations",
    autoTimerHint: "Auto-start",
    sessionTypes: ["Normal", "Quick", "Heavy", "Delicate", "Hot", "Eco"],
    defaultType: "Normal",
    defaultPresetMinutes: 45,
    defaultAutoStartTimer: false,
    defaultNudgeDays: 7,
    defaultWattage: 0,
    defaultThresholds: { remind: 40, warn: 45, overdue: 50 },
    defaultPresets: [
      { id: "p30", minutes: 30, label: "Quick" },
      { id: "p45", minutes: 45, label: "Normal" },
      { id: "p60", minutes: 60, label: "Deep" },
      { id: "p90", minutes: 90, label: "Heavy" }
    ]
  },
  geyser: {
    id: "geyser",
    kind: "geyser",
    defaultName: "My Geyser",
    shortLabel: "Geyser",
    unitSingular: "session",
    unitPlural: "sessions",
    runVerb: "Heat",
    logCta: "Log Geyser ON",
    serviceVerb: "Anode Check",
    servicePast: "Anode Replaced",
    serviceButton: "Mark Anode Done",
    timerTitle: "Turn-Off Timer",
    timerSubtitle: "Avoid leaving the geyser switched on",
    autoTimerHint: "Auto-timer",
    sessionTypes: [],
    defaultType: "Heating",
    defaultPresetMinutes: 15,
    defaultAutoStartTimer: false,
    defaultNudgeDays: 14,
    defaultWattage: 2000,
    defaultThresholds: { remind: 365, warn: 730, overdue: 1095 },
    defaultPresets: [
      { id: "g10", minutes: 10, label: "Quick" },
      { id: "g15", minutes: 15, label: "Shower" },
      { id: "g20", minutes: 20, label: "Warm" },
      { id: "g30", minutes: 30, label: "Full Tank" }
    ]
  }
};

export const VALID_CYCLE_TYPES = APPLIANCE_CONFIGS.washer.sessionTypes;
export const DEFAULT_PRESETS = APPLIANCE_CONFIGS.washer.defaultPresets;

function createId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clampInt(val, min, max, fallback) {
  const num = Number.parseInt(val, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function getApplianceConfig(kind = "washer") {
  return APPLIANCE_CONFIGS[kind] || APPLIANCE_CONFIGS.washer;
}

export function createDefaultAppliance(kind = "washer") {
  const cfg = getApplianceConfig(kind);
  return {
    id: cfg.id,
    kind: cfg.kind,
    machineName: cfg.defaultName,
    currentCount: 0,
    totalLifetimeWashes: 0,
    lastWashAt: null,
    lastDescaleAt: null,
    washHistory: [],
    descaleHistory: [],
    careLogs: [],
    selectedType: cfg.defaultType,
    selectedPresetMinutes: cfg.defaultPresetMinutes,
    autoStartTimer: cfg.defaultAutoStartTimer,
    timer: {
      status: "idle",
      durationSec: 0,
      remainingSec: 0,
      endAt: null,
      label: ""
    },
    settings: {
      nudgeDays: cfg.defaultNudgeDays,
      wattage: cfg.defaultWattage,
      thresholds: { ...cfg.defaultThresholds },
      presets: cfg.defaultPresets.map((p) => ({ ...p }))
    }
  };
}

export function createDefaultState() {
  return {
    version: 2,
    activeAppliance: "washer",
    globalSettings: {
      theme: "system",
      currency: "USD",
      soundEnabled: true
    },
    appliances: {
      washer: createDefaultAppliance("washer"),
      geyser: createDefaultAppliance("geyser")
    }
  };
}

export function normalizeThresholds(raw, defaults = { remind: 40, warn: 45, overdue: 50 }) {
  const remind = clampInt(raw?.remind, 1, 998, defaults.remind);
  const warn = clampInt(raw?.warn, remind, 999, Math.max(remind, defaults.warn));
  const overdue = clampInt(raw?.overdue, warn, 1000, Math.max(warn, defaults.overdue));
  return { remind, warn, overdue };
}

function normalizeAppliance(raw, kind) {
  const cfg = getApplianceConfig(kind);
  const base = createDefaultAppliance(kind);
  if (!raw || typeof raw !== "object") return base;

  const currentCount = clampInt(raw.currentCount, 0, 9999, 0);
  const totalLifetimeWashes = Math.max(
    currentCount,
    clampInt(raw.totalLifetimeWashes, 0, 999999, currentCount)
  );

  const washHistory = Array.isArray(raw.washHistory)
    ? raw.washHistory
        .filter((item) => item && typeof item.timestamp === "number")
        .slice(0, 500)
        .map((item) => ({
          id: typeof item.id === "string" ? item.id : createId("run"),
          type: cfg.sessionTypes.includes(item.type) ? item.type : cfg.defaultType,
          timestamp: item.timestamp,
          durationMinutes:
            typeof item.durationMinutes === "number" && item.durationMinutes > 0
              ? clampInt(item.durationMinutes, 1, 720, cfg.defaultPresetMinutes)
              : null
        }))
    : [];

  const descaleHistory = Array.isArray(raw.descaleHistory)
    ? raw.descaleHistory
        .filter((item) => item && typeof item.timestamp === "number")
        .slice(0, 200)
        .map((item) => ({
          id: typeof item.id === "string" ? item.id : createId("svc"),
          cyclesAtDescale: clampInt(item.cyclesAtDescale, 0, 9999, 0),
          timestamp: item.timestamp,
          note: typeof item.note === "string" ? item.note.slice(0, 80) : "",
          wasOverdue: Boolean(item.wasOverdue)
        }))
    : [];

  const validCareIds = CARE_CATEGORIES.map((c) => c.id);
  const careLogs = Array.isArray(raw.careLogs)
    ? raw.careLogs
        .filter((item) => item && typeof item.timestamp === "number")
        .slice(0, 400)
        .map((item) => {
          const isFree = Boolean(item.isFree);
          const rawCost = Number.parseFloat(item.cost);
          const cost =
            !isFree && Number.isFinite(rawCost) && rawCost > 0
              ? Math.min(1000000, Math.round(rawCost * 100) / 100)
              : 0;
          return {
            id: typeof item.id === "string" ? item.id : createId("care"),
            timestamp: item.timestamp,
            category: validCareIds.includes(item.category) ? item.category : "other",
            title: typeof item.title === "string" ? item.title.trim().slice(0, 60) : "",
            note: typeof item.note === "string" ? item.note.trim().slice(0, 280) : "",
            isFree: isFree || cost === 0,
            cost,
            cyclesAtEvent:
              typeof item.cyclesAtEvent === "number" ? clampInt(item.cyclesAtEvent, 0, 9999, 0) : null,
            tags: Array.isArray(item.tags)
              ? item.tags.filter((t) => typeof t === "string").slice(0, 5)
              : []
          };
        })
        .sort((a, b) => b.timestamp - a.timestamp)
    : [];

  const rawPresets = Array.isArray(raw.settings?.presets) ? raw.settings.presets : base.settings.presets;
  const presets = rawPresets
    .filter((p) => p && Number.isFinite(Number(p.minutes)))
    .slice(0, 12)
    .map((p) => ({
      id: typeof p.id === "string" ? p.id : createId("preset"),
      minutes: clampInt(p.minutes, 1, 720, cfg.defaultPresetMinutes),
      label: typeof p.label === "string" ? p.label.trim().slice(0, 20) : ""
    }));

  const rawName = raw.machineName ?? raw.settings?.machineName;
  const machineName =
    typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 32) : cfg.defaultName;

  return {
    id: cfg.id,
    kind: cfg.kind,
    machineName,
    currentCount,
    totalLifetimeWashes,
    lastWashAt: typeof raw.lastWashAt === "number" ? raw.lastWashAt : washHistory[0]?.timestamp ?? null,
    lastDescaleAt:
      typeof raw.lastDescaleAt === "number" ? raw.lastDescaleAt : descaleHistory[0]?.timestamp ?? null,
    washHistory,
    descaleHistory,
    careLogs,
    selectedType: cfg.sessionTypes.includes(raw.selectedType) ? raw.selectedType : cfg.defaultType,
    selectedPresetMinutes: clampInt(raw.selectedPresetMinutes, 1, 720, cfg.defaultPresetMinutes),
    autoStartTimer:
      raw.autoStartTimer !== undefined ? Boolean(raw.autoStartTimer) : cfg.defaultAutoStartTimer,
    timer: {
      status: ["idle", "running", "paused", "completed"].includes(raw.timer?.status)
        ? raw.timer.status
        : "idle",
      durationSec: clampInt(raw.timer?.durationSec, 0, 43200, 0),
      remainingSec: clampInt(raw.timer?.remainingSec, 0, 43200, 0),
      endAt: typeof raw.timer?.endAt === "number" ? raw.timer.endAt : null,
      label: typeof raw.timer?.label === "string" ? raw.timer.label.slice(0, 24) : ""
    },
    settings: {
      nudgeDays: clampInt(raw.settings?.nudgeDays, 0, 90, cfg.defaultNudgeDays),
      wattage: clampInt(raw.settings?.wattage, 0, 15000, cfg.defaultWattage),
      thresholds: normalizeThresholds(raw.settings?.thresholds, cfg.defaultThresholds),
      presets: presets.length > 0 ? presets : base.settings.presets
    }
  };
}

export function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== "object") return base;

  // Seamless v1 -> v2 migration for existing deployed users
  if (!raw.appliances) {
    const rawTheme = raw.settings?.theme;
    const rawCurrency = raw.settings?.currency;
    return {
      version: 2,
      activeAppliance: "washer",
      globalSettings: {
        theme: ["system", "light", "dark"].includes(rawTheme) ? rawTheme : "system",
        currency: rawCurrency && CURRENCIES[rawCurrency] ? rawCurrency : "USD",
        soundEnabled: raw.settings?.soundEnabled !== undefined ? Boolean(raw.settings.soundEnabled) : true
      },
      appliances: {
        washer: normalizeAppliance(raw, "washer"),
        geyser: createDefaultAppliance("geyser")
      }
    };
  }

  const rawTheme = raw.globalSettings?.theme;
  const rawCurrency = raw.globalSettings?.currency;
  const activeAppliance = raw.activeAppliance === "geyser" ? "geyser" : "washer";

  return {
    version: 2,
    activeAppliance,
    globalSettings: {
      theme: ["system", "light", "dark"].includes(rawTheme) ? rawTheme : "system",
      currency: rawCurrency && CURRENCIES[rawCurrency] ? rawCurrency : "USD",
      soundEnabled:
        raw.globalSettings?.soundEnabled !== undefined ? Boolean(raw.globalSettings.soundEnabled) : true
    },
    appliances: {
      washer: normalizeAppliance(raw.appliances?.washer, "washer"),
      geyser: normalizeAppliance(raw.appliances?.geyser, "geyser")
    }
  };
}

export function loadState(storageImpl = globalThis.localStorage) {
  try {
    const raw = storageImpl?.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createDefaultState();
  }
}

export function saveState(state, storageImpl = globalThis.localStorage) {
  try {
    storageImpl?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function getActiveAppliance(state, applianceId = state?.activeAppliance) {
  const id = applianceId === "geyser" ? "geyser" : "washer";
  return state.appliances[id];
}

export function updateAppliance(state, applianceId, updater) {
  const id = applianceId === "geyser" ? "geyser" : "washer";
  const current = state.appliances[id];
  const nextAppliance = updater(current, getApplianceConfig(id));
  return {
    ...state,
    appliances: {
      ...state.appliances,
      [id]: nextAppliance
    }
  };
}

export function switchAppliance(state, applianceId) {
  const id = applianceId === "geyser" ? "geyser" : "washer";
  if (state.activeAppliance === id) return state;
  return { ...state, activeAppliance: id };
}

export function computeCycleStatus(count, thresholds, kind = "washer") {
  const cfg = getApplianceConfig(kind);
  const { remind, warn, overdue } = normalizeThresholds(thresholds, cfg.defaultThresholds);
  const safeCount = Math.max(0, Number(count) || 0);
  const progressRatio = overdue > 0 ? Math.min(1, safeCount / overdue) : 1;
  const remainingToOverdue = Math.max(0, overdue - safeCount);
  const svcName = cfg.serviceVerb.toLowerCase();

  if (safeCount >= overdue) {
    return {
      level: "overdue",
      label: `Overdue · ${overdue}+`,
      description: `${cfg.serviceVerb} overdue (${safeCount}/${overdue} ${cfg.unitPlural}). Clean tank/drum and reset.`,
      progressRatio,
      remainingToOverdue: 0
    };
  }
  if (safeCount >= warn) {
    return {
      level: "warn",
      label: `Warning · ${warn}+`,
      description: `${cfg.serviceVerb} soon—only ${remainingToOverdue} ${remainingToOverdue === 1 ? cfg.unitSingular : cfg.unitPlural} until ${overdue}.`,
      progressRatio,
      remainingToOverdue
    };
  }
  if (safeCount >= remind) {
    return {
      level: "remind",
      label: `Reminder · ${remind}+`,
      description: `Approaching ${svcName} window (${safeCount}/${overdue}). Plan maintenance soon.`,
      progressRatio,
      remainingToOverdue
    };
  }
  return {
    level: "healthy",
    label: "Healthy",
    description: `${remainingToOverdue} ${remainingToOverdue === 1 ? cfg.unitSingular : cfg.unitPlural} until ${overdue}-${cfg.unitSingular} limit.`,
    progressRatio,
    remainingToOverdue
  };
}

export function logWashCycle(
  state,
  { type, timestamp = Date.now(), applianceId = state.activeAppliance, durationMinutes = null } = {}
) {
  return updateAppliance(state, applianceId, (app, cfg) => {
    const chosenType = type ?? app.selectedType;
    const cycleType = cfg.sessionTypes.includes(chosenType) ? chosenType : cfg.defaultType;
    const parsedDur =
      typeof durationMinutes === "number" && durationMinutes > 0
        ? clampInt(durationMinutes, 1, 720, app.selectedPresetMinutes)
        : null;
    const entry = {
      id: createId("run"),
      type: cycleType,
      timestamp,
      durationMinutes: parsedDur
    };
    return {
      ...app,
      currentCount: app.currentCount + 1,
      totalLifetimeWashes: app.totalLifetimeWashes + 1,
      lastWashAt: timestamp,
      selectedType: cycleType,
      washHistory: [entry, ...app.washHistory].slice(0, 500)
    };
  });
}

export function undoLastWash(state, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    if (app.currentCount <= 0 && app.washHistory.length === 0) return app;
    const nextHistory = app.washHistory.slice(1);
    return {
      ...app,
      currentCount: Math.max(0, app.currentCount - 1),
      totalLifetimeWashes: Math.max(0, app.totalLifetimeWashes - 1),
      lastWashAt: nextHistory[0]?.timestamp ?? null,
      washHistory: nextHistory
    };
  });
}

export function deleteWashEntry(state, id, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    const index = app.washHistory.findIndex((item) => item.id === id);
    if (index === -1) return app;
    const nextHistory = app.washHistory.filter((item) => item.id !== id);
    return {
      ...app,
      currentCount: Math.max(0, app.currentCount - 1),
      totalLifetimeWashes: Math.max(0, app.totalLifetimeWashes - 1),
      lastWashAt: nextHistory[0]?.timestamp ?? null,
      washHistory: nextHistory
    };
  });
}

export function recordDescale(
  state,
  { note = "", timestamp = Date.now(), logToCare = false, isFree = true, cost = 0, applianceId = state.activeAppliance } = {}
) {
  const cleanNote = String(note || "").trim().slice(0, 80);
  let nextState = updateAppliance(state, applianceId, (app) => {
    const entry = {
      id: createId("svc"),
      cyclesAtDescale: app.currentCount,
      timestamp,
      note: cleanNote,
      wasOverdue: app.currentCount >= app.settings.thresholds.overdue
    };
    return {
      ...app,
      currentCount: 0,
      lastDescaleAt: timestamp,
      descaleHistory: [entry, ...app.descaleHistory].slice(0, 200)
    };
  });

  if (logToCare) {
    const appBefore = getActiveAppliance(state, applianceId);
    const cfg = getApplianceConfig(applianceId);
    nextState = addCareLog(
      nextState,
      {
        timestamp,
        category: "deep_clean",
        title: `${cfg.servicePast} (${appBefore.currentCount} ${cfg.unitPlural})`,
        note: cleanNote || `Completed ${cfg.serviceVerb.toLowerCase()} & counter reset`,
        isFree,
        cost,
        cyclesAtEvent: appBefore.currentCount,
        tags: isFree ? ["Free"] : []
      },
      applianceId
    );
  }
  return nextState;
}

export function setManualCount(state, count, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    const nextCount = clampInt(count, 0, 999, app.currentCount);
    const delta = nextCount - app.currentCount;
    return {
      ...app,
      currentCount: nextCount,
      totalLifetimeWashes: Math.max(nextCount, app.totalLifetimeWashes + delta)
    };
  });
}

export function updateSettings(state, partial, applianceId = state.activeAppliance) {
  const g = state.globalSettings;
  const nextGlobal = {
    theme: ["system", "light", "dark"].includes(partial.theme) ? partial.theme : g.theme,
    currency: partial.currency && CURRENCIES[partial.currency] ? partial.currency : g.currency,
    soundEnabled: partial.soundEnabled !== undefined ? Boolean(partial.soundEnabled) : g.soundEnabled
  };

  let nextState = { ...state, globalSettings: nextGlobal };

  const touchesApp =
    partial.machineName !== undefined ||
    partial.thresholds !== undefined ||
    partial.nudgeDays !== undefined ||
    partial.wattage !== undefined;

  if (touchesApp) {
    nextState = updateAppliance(nextState, applianceId, (app, cfg) => {
      const nextThresholds = partial.thresholds
        ? normalizeThresholds(partial.thresholds, cfg.defaultThresholds)
        : app.settings.thresholds;
      const machineName =
        typeof partial.machineName === "string" && partial.machineName.trim()
          ? partial.machineName.trim().slice(0, 32)
          : app.machineName;
      const nudgeDays =
        partial.nudgeDays !== undefined
          ? clampInt(partial.nudgeDays, 0, 90, app.settings.nudgeDays)
          : app.settings.nudgeDays;
      const wattage =
        partial.wattage !== undefined
          ? clampInt(partial.wattage, 0, 15000, app.settings.wattage)
          : app.settings.wattage;

      return {
        ...app,
        machineName,
        settings: {
          ...app.settings,
          nudgeDays,
          wattage,
          thresholds: nextThresholds
        }
      };
    });
  }

  return nextState;
}

export function addCustomPreset(state, { minutes, label = "" }, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    const safeMinutes = clampInt(minutes, 1, 720, app.selectedPresetMinutes);
    const cleanLabel = String(label || "").trim().slice(0, 20);
    const exists = app.settings.presets.some(
      (p) => p.minutes === safeMinutes && p.label.toLowerCase() === cleanLabel.toLowerCase()
    );
    if (exists) return app;

    const nextPresets = [
      ...app.settings.presets,
      { id: createId("preset"), minutes: safeMinutes, label: cleanLabel }
    ]
      .sort((a, b) => a.minutes - b.minutes)
      .slice(0, 12);

    return {
      ...app,
      selectedPresetMinutes: safeMinutes,
      settings: {
        ...app.settings,
        presets: nextPresets
      }
    };
  });
}

export function removePreset(state, id, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    if (app.settings.presets.length <= 1) return app;
    return {
      ...app,
      settings: {
        ...app.settings,
        presets: app.settings.presets.filter((p) => p.id !== id)
      }
    };
  });
}

export function addCareLog(
  state,
  {
    timestamp = Date.now(),
    category = "other",
    title = "",
    note = "",
    isFree = true,
    cost = 0,
    cyclesAtEvent,
    tags = []
  } = {},
  applianceId = state.activeAppliance
) {
  return updateAppliance(state, applianceId, (app) => {
    const validIds = CARE_CATEGORIES.map((c) => c.id);
    const safeCat = validIds.includes(category) ? category : "other";
    const parsedCost = Number.parseFloat(cost);
    const cleanCost =
      !isFree && Number.isFinite(parsedCost) && parsedCost > 0
        ? Math.min(1000000, Math.round(parsedCost * 100) / 100)
        : 0;
    const cleanNote = String(note || "").trim().slice(0, 280);
    const cleanTitle =
      String(title || "").trim().slice(0, 60) ||
      cleanNote.slice(0, 48) ||
      (CARE_CATEGORIES.find((c) => c.id === safeCat)?.label ?? "Care Note");

    const eventCycles =
      cyclesAtEvent === undefined
        ? app.currentCount
        : typeof cyclesAtEvent === "number"
          ? clampInt(cyclesAtEvent, 0, 9999, app.currentCount)
          : null;

    const entry = {
      id: createId("care"),
      timestamp: typeof timestamp === "number" ? timestamp : Date.now(),
      category: safeCat,
      title: cleanTitle,
      note: cleanNote,
      isFree: Boolean(isFree) || cleanCost === 0,
      cost: cleanCost,
      cyclesAtEvent: eventCycles,
      tags: Array.isArray(tags) ? tags.filter((t) => typeof t === "string").slice(0, 5) : []
    };

    const nextLogs = [entry, ...(app.careLogs || [])]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 400);

    return {
      ...app,
      careLogs: nextLogs
    };
  });
}

export function updateCareLog(state, id, patch, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => {
    const list = app.careLogs || [];
    if (!list.some((item) => item.id === id)) return app;

    const validIds = CARE_CATEGORIES.map((c) => c.id);
    const nextLogs = list
      .map((item) => {
        if (item.id !== id) return item;
        const nextIsFree = patch.isFree !== undefined ? Boolean(patch.isFree) : item.isFree;
        const rawCost = patch.cost !== undefined ? Number.parseFloat(patch.cost) : item.cost;
        const cleanCost =
          !nextIsFree && Number.isFinite(rawCost) && rawCost > 0
            ? Math.min(1000000, Math.round(rawCost * 100) / 100)
            : 0;
        return {
          ...item,
          timestamp: typeof patch.timestamp === "number" ? patch.timestamp : item.timestamp,
          category: validIds.includes(patch.category) ? patch.category : item.category,
          title:
            typeof patch.title === "string" && patch.title.trim()
              ? patch.title.trim().slice(0, 60)
              : item.title,
          note: typeof patch.note === "string" ? patch.note.trim().slice(0, 280) : item.note,
          isFree: nextIsFree || cleanCost === 0,
          cost: cleanCost,
          tags: Array.isArray(patch.tags) ? patch.tags.slice(0, 5) : item.tags
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp);

    return {
      ...app,
      careLogs: nextLogs
    };
  });
}

export function deleteCareLog(state, id, applianceId = state.activeAppliance) {
  return updateAppliance(state, applianceId, (app) => ({
    ...app,
    careLogs: (app.careLogs || []).filter((item) => item.id !== id)
  }));
}

export function computeHistoryStats(appOrState, now = Date.now()) {
  const app = appOrState?.appliances ? getActiveAppliance(appOrState) : appOrState;
  const descales = app.descaleHistory || [];
  const totalDescales = descales.length;
  const avgPerDescale =
    totalDescales > 0
      ? Math.round(descales.reduce((sum, item) => sum + item.cyclesAtDescale, 0) / totalDescales)
      : null;

  const msPerDay = 86400000;
  const daysSinceLastWash =
    typeof app.lastWashAt === "number" ? Math.max(0, Math.floor((now - app.lastWashAt) / msPerDay)) : null;
  const daysSinceLastDescale =
    typeof app.lastDescaleAt === "number"
      ? Math.max(0, Math.floor((now - app.lastDescaleAt) / msPerDay))
      : null;

  const wattage = Number(app.settings?.wattage) || 0;
  const totalMinutesLogged = (app.washHistory || []).reduce(
    (sum, r) => sum + (typeof r.durationMinutes === "number" ? r.durationMinutes : 0),
    0
  );
  const estimatedKwh =
    wattage > 0 && totalMinutesLogged > 0
      ? Math.round(((wattage / 1000) * (totalMinutesLogged / 60)) * 10) / 10
      : null;

  return {
    totalLifetimeWashes: app.totalLifetimeWashes,
    totalDescales,
    avgPerDescale,
    daysSinceLastWash,
    daysSinceLastDescale,
    estimatedKwh
  };
}

export function parseShortcutParams(searchString) {
  const params = new URLSearchParams(searchString || "");
  const appliance = params.get("appliance") === "geyser" ? "geyser" : "washer";
  const cfg = getApplianceConfig(appliance);
  const action = params.get("action") === "log" ? "log" : null;
  const rawType = params.get("type");
  const type = cfg.sessionTypes.includes(rawType) ? rawType : null;
  const rawTimer = Number.parseInt(params.get("timer") || "", 10);
  const timerMinutes = Number.isFinite(rawTimer) && rawTimer > 0 && rawTimer <= 720 ? rawTimer : null;
  return { appliance, action, type, timerMinutes };
}

export function buildShortcutUrl(
  baseUrl,
  { appliance = "washer", type, timerMinutes = 0 } = {}
) {
  const cleanBase = baseUrl || DEFAULT_FALLBACK_URL;
  const cfg = getApplianceConfig(appliance);
  const url = new URL(cleanBase);
  url.search = "";
  if (cfg.id !== "washer") {
    url.searchParams.set("appliance", cfg.id);
  }
  url.searchParams.set("action", "log");
  if (type && cfg.sessionTypes.includes(type) && type !== cfg.defaultType) {
    url.searchParams.set("type", type);
  }
  const mins = Number.parseInt(timerMinutes, 10);
  if (Number.isFinite(mins) && mins > 0 && mins <= 720) {
    url.searchParams.set("timer", String(mins));
  }
  return url.toString();
}
