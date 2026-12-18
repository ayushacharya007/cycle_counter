/**
 * CycleCare Smart Maintenance Log, On-Device Note Analyzer, Spending Breakdown & Routine Checklist.
 * Pure functions — zero external APIs, 100% private & offline.
 */

export const CARE_CATEGORIES = [
  { id: "deep_clean", label: "Deep Clean", color: "#0ea5e9" },
  { id: "part", label: "Part Replacement", color: "#8b5cf6" },
  { id: "repair", label: "Repair / Service", color: "#f97316" },
  { id: "supplies", label: "Supplies", color: "#10b981" },
  { id: "other", label: "Other", color: "#64748b" }
];

export const CURRENCIES = {
  USD: { code: "USD", symbol: "$", label: "USD ($)" },
  NPR: { code: "NPR", symbol: "Rs ", label: "NPR (Rs)" },
  INR: { code: "INR", symbol: "₹", label: "INR (₹)" },
  EUR: { code: "EUR", symbol: "€", label: "EUR (€)" },
  GBP: { code: "GBP", symbol: "£", label: "GBP (£)" },
  AUD: { code: "AUD", symbol: "A$", label: "AUD (A$)" }
};

export const ROUTINE_CHECKS_BY_KIND = {
  washer: [
    {
      id: "filter_clean",
      title: "Drain Pump Filter Clean",
      intervalDays: 60,
      noteTemplate: "Cleaned drain pump coin trap & filter",
      keywords: ["filter", "coin trap", "drain trap", "lint trap", "pump filter"]
    },
    {
      id: "gasket_wipe",
      title: "Door Gasket & Drawer Wipe",
      intervalDays: 30,
      noteTemplate: "Wiped rubber door gasket & detergent drawer",
      keywords: ["gasket", "rubber", "seal", "drawer", "dispenser", "mold"]
    },
    {
      id: "hose_check",
      title: "Inlet Hose & Mesh Check",
      intervalDays: 180,
      noteTemplate: "Inspected water inlet hoses & mesh screen",
      keywords: ["inlet", "hose", "mesh", "pipe", "supply line"]
    }
  ],
  geyser: [
    {
      id: "anode_check",
      title: "Magnesium Anode Rod Check",
      intervalDays: 365,
      noteTemplate: "Inspected magnesium anode rod for corrosion",
      keywords: ["anode", "magnesium", "rod", "corrosion"]
    }
  ]
};

export const ROUTINE_CHECKS = ROUTINE_CHECKS_BY_KIND.washer;

export function getRoutineChecks(kind = "washer") {
  return ROUTINE_CHECKS_BY_KIND[kind] || ROUTINE_CHECKS_BY_KIND.washer;
}

const CATEGORY_RULES = [
  {
    id: "part",
    keywords: [
      "replace",
      "replaced",
      "replacement",
      "new part",
      "spare",
      "valve",
      "prv",
      "pump",
      "belt",
      "bearing",
      "gasket",
      "seal",
      "hose",
      "pipe",
      "motor",
      "pcb",
      "board",
      "heater",
      "element",
      "coil",
      "anode",
      "rod",
      "thermostat",
      "cutout",
      "flange",
      "shock",
      "damper",
      "drum spider",
      "switch",
      "latch",
      "knob",
      "capacitor"
    ]
  },
  {
    id: "repair",
    keywords: [
      "repair",
      "repaired",
      "fix",
      "fixed",
      "technician",
      "mechanic",
      "plumber",
      "service",
      "servicing",
      "checkup",
      "inspect",
      "leak",
      "leaking",
      "vibration",
      "noise",
      "error code",
      "won't spin",
      "not draining",
      "warranty claim"
    ]
  },
  {
    id: "supplies",
    keywords: [
      "bought",
      "buy",
      "purchased",
      "tablet",
      "tablets",
      "affresh",
      "descaler",
      "detergent",
      "softener",
      "powder",
      "liquid",
      "pods",
      "stand",
      "cover",
      "laundry bag",
      "cleaner pack"
    ]
  },
  {
    id: "deep_clean",
    keywords: [
      "deep clean",
      "descale",
      "descaled",
      "tub clean",
      "drum clean",
      "clean",
      "cleaned",
      "vinegar",
      "baking soda",
      "citric",
      "filter",
      "coin trap",
      "gasket",
      "drawer",
      "sanitize",
      "mold",
      "rinse",
      "flush",
      "flushed",
      "sediment",
      "tank clean",
      "scale"
    ]
  }
];

export function getCategoryMeta(categoryId) {
  return CARE_CATEGORIES.find((c) => c.id === categoryId) || CARE_CATEGORIES[CARE_CATEGORIES.length - 1];
}

export function formatMoney(amount, currencyCode = "USD") {
  const cur = CURRENCIES[currencyCode] || CURRENCIES.USD;
  const num = Number(amount) || 0;
  const formatted = Number.isInteger(num)
    ? num.toLocaleString("en-US")
    : num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${cur.symbol}${formatted}`;
}

/**
 * Smart on-device analyzer: extracts category, paid/free status, cost amount, and tags
 * from a plain-English maintenance note.
 */
export function analyzeCareNote(noteText) {
  const text = String(noteText || "").trim();
  const lower = text.toLowerCase();

  // 1. Detect category
  let category = "other";
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      category = rule.id;
      break;
    }
  }

  // 2. Detect explicit free / warranty phrases
  const freeSignals = [
    /\bfree\b/i,
    /\bwarranty\b/i,
    /\bno\s+cost\b/i,
    /\bno\s+charge\b/i,
    /\bzero\s+cost\b/i,
    /\bdiy\b/i,
    /\bcomplimentary\b/i
  ];
  const hasFreeSignal = freeSignals.some((rx) => rx.test(text));

  // 3. Extract monetary amount carefully (ignoring dates, cycle counts, durations)
  let detectedAmount = null;
  const amountPatterns = [
    /(?:[$₹€£]|rs\.?|npr|usd|inr|eur|gbp|aud)\s*([0-9]{1,7}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i,
    /([0-9]{1,7}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|npr|usd|inr|eur|gbp|aud|dollars?|rupees?|bucks)\b/i,
    /\b(?:paid|cost|spent|price|charged|bill|fee)\s*(?:of|:|was|is)?\s*([0-9]{1,7}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)(?!\s*(?:cycles?|mins?|minutes?|hours?|days?|months?|years?))/i
  ];

  for (const rx of amountPatterns) {
    const match = text.match(rx);
    if (match && match[1]) {
      const parsed = Number.parseFloat(match[1].replace(/,/g, ""));
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1000000) {
        detectedAmount = parsed;
        break;
      }
    }
  }

  let isFree = false;
  let amount = 0;
  if (detectedAmount !== null) {
    if (detectedAmount === 0) {
      isFree = true;
      amount = 0;
    } else {
      isFree = false;
      amount = detectedAmount;
    }
  } else if (hasFreeSignal || category === "deep_clean") {
    isFree = hasFreeSignal || detectedAmount === null;
    amount = 0;
  }

  // 4. Auto-generate helpful tags
  const tags = [];
  if (/\bwarranty\b/i.test(text)) tags.push("Warranty");
  if (/\btechnician|mechanic|plumber|service center\b/i.test(text)) tags.push("Technician");
  if (/\bdiy|myself|self\b/i.test(text)) tags.push("DIY");
  if (isFree && !tags.includes("Warranty")) tags.push("Free");

  return {
    category,
    isFree,
    amount,
    tags,
    confidence: detectedAmount !== null || category !== "other" ? "detected" : "default"
  };
}

/**
 * Generates structured spend breakdowns, plain-English insights, and routine health checklist.
 */
export function buildCareInsights(target, nowOrOpts = Date.now()) {
  const opts = typeof nowOrOpts === "number" ? { now: nowOrOpts } : nowOrOpts || {};
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const kind = opts.kind || target?.kind || "washer";
  const currency = opts.currency || target?.settings?.currency || "USD";
  const logs = Array.isArray(target?.careLogs) ? target.careLogs : [];
  const totalRuns = Math.max(
    0,
    Number(target?.totalLifetimeCycles ?? target?.totalLifetimeWashes) || 0
  );
  const unitLabel = kind === "geyser" ? "session" : "wash";

  let totalSpent = 0;
  let paidCount = 0;
  let freeCount = 0;
  let last90DaysSpent = 0;
  const cutoff90d = now - 90 * 86400000;

  const catBuckets = {};
  for (const cat of CARE_CATEGORIES) {
    catBuckets[cat.id] = {
      id: cat.id,
      label: cat.label,
      color: cat.color,
      totalSpent: 0,
      count: 0,
      paidCount: 0,
      freeCount: 0,
      sharePct: 0
    };
  }

  for (const item of logs) {
    const catId = catBuckets[item.category] ? item.category : "other";
    const bucket = catBuckets[catId];
    const cost = item.isFree ? 0 : Math.max(0, Number(item.cost) || 0);
    bucket.count += 1;

    if (item.isFree || cost === 0) {
      freeCount += 1;
      bucket.freeCount += 1;
    } else {
      paidCount += 1;
      bucket.paidCount += 1;
      bucket.totalSpent += cost;
      totalSpent += cost;
      if (item.timestamp >= cutoff90d) {
        last90DaysSpent += cost;
      }
    }
  }

  const byCategory = Object.values(catBuckets)
    .filter((b) => b.count > 0)
    .map((b) => ({
      ...b,
      sharePct: totalSpent > 0 ? Math.round((b.totalSpent / totalSpent) * 100) : 0
    }))
    .sort((a, b) => b.totalSpent - a.totalSpent || b.count - a.count);

  const topSpendCategory = byCategory.find((b) => b.totalSpent > 0) || null;
  const costPerWash = totalRuns > 0 && totalSpent > 0 ? totalSpent / totalRuns : null;

  // Routine health checklist evaluation
  const checks = getRoutineChecks(kind);
  const routineStatus = checks.map((check) => {
    const matching = logs.find((entry) => {
      const hay = `${entry.title || ""} ${entry.note || ""}`.toLowerCase();
      return check.keywords.some((kw) => hay.includes(kw));
    });
    const lastAt = matching ? matching.timestamp : null;
    const daysAgo = typeof lastAt === "number" ? Math.max(0, Math.floor((now - lastAt) / 86400000)) : null;
    const isDue = daysAgo === null || daysAgo >= check.intervalDays;
    return {
      ...check,
      lastAt,
      daysAgo,
      isDue
    };
  });

  // Plain-English AI-style summary sentences
  const summaryLines = [];
  if (logs.length === 0) {
    summaryLines.push(
      kind === "geyser"
        ? "No geyser care notes yet. Try \"Flushed tank sediment free\" or \"Replaced heating element $25\" to unlock insights."
        : "No maintenance notes yet. Add a note like \"Deep cleaned drum free\" or \"Replaced inlet hose $28\" to unlock spending insights."
    );
  } else {
    summaryLines.push(
      `You logged ${logs.length} care event${logs.length === 1 ? "" : "s"} totaling ${formatMoney(totalSpent, currency)} (${paidCount} paid, ${freeCount} free/warranty).`
    );
    if (topSpendCategory) {
      summaryLines.push(
        `Top expense: ${topSpendCategory.label} at ${formatMoney(topSpendCategory.totalSpent, currency)} (${topSpendCategory.sharePct}% of total spend across ${topSpendCategory.count} item${topSpendCategory.count === 1 ? "" : "s"}).`
      );
    } else {
      summaryLines.push(`All logged maintenance so far has been ${formatMoney(0, currency)} (free or under warranty).`);
    }
    if (costPerWash !== null) {
      summaryLines.push(
        `Maintenance averages ${formatMoney(costPerWash, currency)} per ${unitLabel} across ${totalRuns} lifetime ${unitLabel}s.`
      );
    }
    if (last90DaysSpent > 0) {
      summaryLines.push(
        `In the last 90 days, you spent ${formatMoney(last90DaysSpent, currency)}.`
      );
    }
    const latest = logs[0];
    if (latest) {
      const latestCost = latest.isFree ? "Free" : formatMoney(latest.cost, currency);
      const latestDays = Math.max(0, Math.floor((now - latest.timestamp) / 86400000));
      const when = latestDays === 0 ? "today" : `${latestDays}d ago`;
      summaryLines.push(
        `Most recent: "${latest.title || latest.note}" (${getCategoryMeta(latest.category).label}, ${latestCost}, ${when}).`
      );
    }
  }

  return {
    totalCount: logs.length,
    totalSpent,
    paidCount,
    freeCount,
    last90DaysSpent,
    costPerWash,
    byCategory,
    topSpendCategory,
    routineStatus,
    summaryLines
  };
}
