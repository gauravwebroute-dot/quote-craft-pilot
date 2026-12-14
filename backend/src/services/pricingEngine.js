/**
 * Pure pricing calculation. Given one extracted part + a rate card, returns
 * a full cost breakdown. No AI, no randomness, no network calls — same
 * input always produces the same output.
 *
 * @param {object} part - one entry from the extraction output's `parts[]`
 * @param {object} [rateCard] - shop rate card
 * @param {object} [overrides] - per-quote adjustments
 */
import { lotFeeProduct } from "./lotFees.js";

const validRate = (v) => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * True when the drawing / scope-of-work masking text asks for masking ("MASK PER DRAWING", "masking required",
 * "masked areas"). Plain negations ("no masking", "do not mask", "none", "not required") and empty or
 * NOT_SPECIFIED text do not count.
 */
export function maskingRequiredByNote(text) {
  const t = String(text ?? "").trim();
  if (!t) return false;
  // "do not coat" is the client's phrase for a masked area (confirmed Dec 14).
  if (/\bdo\s+not\s+coat\b/i.test(t)) return true;
  if (!/mask/i.test(t)) return false;
  if (/\b(no|not|without|don'?t|do not|never)\b[^.;,]{0,20}\bmask/i.test(t)) return false;
  if (/\bmask\w*\b[^.;,]{0,20}\b(not required|none|n\/a)\b/i.test(t)) return false;
  return true;
}

/**
 * @param rateOverrides optional per-quote rate overrides, all in $ per square inch:
 *   { powder|ceramic|other: { coating?, masking? }, chemFilm? }. A part's own `rateOverride`
 *   ({ coatingPerSqIn?, maskingPerSqIn? }) wins over these. The rate card itself is never changed.
 */
export function calculatePartPrice(part, rateCard, overrides = {}, rateOverrides = {}) {
  const missing = [];
  const area = part.coatingAreaSqIn ?? part.totalSurfaceAreaSqIn;
  if (area == null) missing.push("surface area (coatingAreaSqIn or totalSurfaceAreaSqIn)");

  if (missing.length) {
    return {
      priced: false,
      rateClass: lotFeeProduct(part, rateCard?.lotFees ?? {})?.key ?? "other",
      reason: `Cannot price — missing required field(s): ${missing.join(", ")}. ` +
        `This is expected for drawings with no dimension callouts (see extractionNotes) — ` +
        `an estimator needs to supply area manually before this part can be priced.`,
      part,
    };
  }

  const rc = rateCard;
  const adj = { ...rc.adjustments, ...overrides };

  const totalArea = Number(area) || 0;
  const maskedArea = Number(part.maskingAreaSqIn) || 0;
  // No quantity on the RFQ: price one piece and say so (quantityAssumed) instead of leaving the part unpriced.
  const quantityAssumed = !(Number(part.quantity) > 0);
  const quantity = quantityAssumed ? 1 : Number(part.quantity);

  // Calculate hole count from dimensions.holes if available
  let holesCount = 0;
  if (Array.isArray(part.dimensions?.holes)) {
    holesCount = part.dimensions.holes.reduce((sum, h) => sum + (Number(h.count) || 0), 0);
  } else if (typeof part.dimensions?.holeCount === "number") {
    holesCount = part.dimensions.holeCount;
  }

  // --- 2. Media Blasting ---
  const blastMinPerSqIn = rc.mediaBlasting?.minPerSqIn ?? 0.03;
  const blastTime = round2(totalArea * blastMinPerSqIn);
  const blastRate = rc.mediaBlasting?.ratePerSqIn ?? 0;
  const blastCost = round2(totalArea * blastRate);
  const mediaBlasting = {
    totalArea: round2(totalArea),
    timeMinutes: blastTime,
    timeText: `${Math.round(blastTime)} min/unit`, // shown as a whole number; timeMinutes keeps the exact value
    timeRateText: `${blastMinPerSqIn} min/SI`,
    cost: blastCost,
    costText: blastCost === 0 ? "Included ($0.00/SI)" : `$${blastCost.toFixed(2)}`,
  };

  // --- 3. Cerakote Coating Process ---
  const coatMinPerSqIn = rc.coating?.minPerSqIn ?? 0.03;
  const coatTime = round2(totalArea * coatMinPerSqIn);
  // Rate per SQUARE INCH used in the maths. A process-specific rule (e.g. powder coat priced per square
  // foot) overrides the default shop rate; no matching rule = priced like Cerakote.
  const processText = `${part.coatingBom?.process ?? ""} ${part.coatingBom?.topcoat ?? ""}`;
  const rateRule = (rc.coating?.processRates ?? []).find((r) => {
    try {
      return r?.match && new RegExp(r.match, "i").test(processText);
    } catch {
      return false;
    }
  });
  const ruleSqFt = Number(rateRule?.ratePerSqFt);
  const ruleSqIn = Number(rateRule?.ratePerSqIn);
  const usesSqFt = Number.isFinite(ruleSqFt) && ruleSqFt > 0;
  const coatRateDefault = usesSqFt
    ? ruleSqFt / SQ_IN_PER_SQ_FT
    : Number.isFinite(ruleSqIn) && ruleSqIn > 0
      ? ruleSqIn
      : (rc.coating?.ratePerSqIn ?? 0.40);
  // Per-quote overrides (QuotePilot estimate only): this part's own rate, else the quote-wide rate for its
  // coating type (powder / ceramic = Cerakote / other), else the rate card default.
  const rateClass = lotFeeProduct(part, rc.lotFees ?? {})?.key ?? "other";
  const classOv = rateOverrides?.[rateClass] ?? {};
  const partOv = part.rateOverride ?? {};
  const coatOverride = validRate(partOv.coatingPerSqIn) ?? validRate(classOv.coating);
  const coatRate = coatOverride ?? coatRateDefault;
  // Show the rate in the unit it was agreed in ($/SF for rules given per SF, otherwise $/SI).
  const fmtRate = (perSqIn) =>
    usesSqFt ? `$${(perSqIn * SQ_IN_PER_SQ_FT).toFixed(2)}/SF` : `$${perSqIn.toFixed(2)}/SI`;
  const coatCost = round2(totalArea * coatRate);

  // --- Masking (PRD v2 Item 2; priced from the coating rate, so it follows the coating section) ---
  // Masking = 15% of the coating rate (rate card), charged on the total area.
  // A masking rate typed in by the operator (this part, else quote-wide) is used as is; otherwise it follows the coating rate.
  const maskPct = Number(rc.masking?.pctOfCoatingRate) || 0;
  const maskOverride = validRate(partOv.maskingPerSqIn) ?? validRate(classOv.masking);
  const maskingRate = maskOverride ?? coatRate * maskPct;
  // The drawing or scope of work can also say it in words ("MASK PER DRAWING", "masking", "masked areas").
  const maskingNoted = maskingRequiredByNote(part.coatingBom?.masking);
  const isMaskingNeeded = maskedArea > 0 || holesCount > 0 || maskingNoted;
  const maskingUnmeasured = maskingNoted && !(maskedArea > 0) && !(holesCount > 0);
  const maskingCost = isMaskingNeeded ? round2(totalArea * maskingRate) : 0;
  const masking = {
    totalArea: round2(totalArea),
    maskedArea: round2(maskedArea),
    holes: holesCount,
    holesDescription: rc.masking?.defaultHoleDescription || "less than 1\" dia",
    cost: maskingCost,
    unmeasured: Boolean(maskingUnmeasured),
    rateText: isMaskingNeeded
      ? `+${fmtRate(maskingRate)} of total area (${maskOverride !== null ? "custom rate" : `${(maskPct * 100).toFixed(0)}% of coating rate`})${maskingUnmeasured ? ". Masking is required per the drawing, but the masked area could not be measured. Please review." : ""}`
      : "$0.00 (no masking required)",
    unitCostText: `$${maskingCost.toFixed(2)} (unit)`,
  };

  const materialOzPerSqIn = rc.coating?.materialOzPerSqIn ?? 0.0035;
  const materialOz = Math.round(totalArea * materialOzPerSqIn * 1000) / 1000;

  const rawColor = part.coatingBom?.color || part.coatingBom?.topcoat || "";
  // Process name comes from the customer's document (coatingBom.process); the rate card name is only the shop default.
  const docProcess = String(part.coatingBom?.process ?? "").trim();
  // Parts outside the shop's named products (plating etc.) must not be labelled with the default Cerakote process.
  const neutralLabel = !docProcess && rateClass === "other" ? "Other coating" : "";
  const processLabel = docProcess || neutralLabel || String(rc.coating?.processName ?? "Coating").replace(/\s*(coating\s*)?process$/i, "").trim() || "Coating";
  // Prefix the process unless the colour text already starts with it (e.g. "Cerakote H-146 ...").
  const colorComplexity = rawColor
    ? new RegExp(`^${processLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(rawColor)
      ? rawColor
      : `${processLabel} ${rawColor}`
    : (rc.coating?.defaultColorComplexity || "TBD");
  const ovenTime = rc.coating?.defaultOvenTime || "TBD";

  const coating = {
    processName: docProcess
      ? `${docProcess} Process`
      : neutralLabel
        ? "Other coating process"
        : rc.coating?.processName || `${processLabel} Process`,
    totalArea: round2(totalArea),
    timeMinutes: coatTime,
    timeText: `${Math.round(coatTime)} min/unit`, // shown as a whole number; timeMinutes keeps the exact value
    timeRateText: `${coatMinPerSqIn} min/SI`,
    cost: coatCost,
    costText: `$${coatCost.toFixed(2)}/unit`,
    costRateText: fmtRate(coatRate),
    materialOz,
    materialText: `${materialOz.toFixed(1)} oz`, // shown with one decimal; materialOz keeps the exact value
    materialRateText: `${materialOzPerSqIn} oz/SI`,
    colorComplexity,
    ovenTime,
  };

  // --- Base Direct Cost ---
  const directCost = round2(maskingCost + blastCost + coatCost);

  // --- Adjustments (per unit) ---
  const rushPct = Number(adj.rushOrderPct) || 0;
  const rushOrderCost = round2(directCost * rushPct);

  const setupPct = Number(adj.setupExtraWorkPct) || 0;
  const setupCost = round2(directCost * setupPct);

  const shippingFlat = Number(adj.shippingFlat) || 0;
  const shippingCost = round2(shippingFlat);

  const discountPct = Number(adj.discountPct) || 0;
  const discountCost = round2(directCost * discountPct);

  const overheadPct = Number(adj.overheadProfitPct) || 0;
  const overheadProfitCost = round2(directCost * overheadPct);

  const chemFilmRequested = Boolean(overrides.chemFilm || adj.chemFilm);
  const chemFilmRate = validRate(rateOverrides?.chemFilm) ?? rc.chemFilm?.ratePerSqIn ?? 0.03;
  const chemFilmMinFee = rc.chemFilm?.minimumLotFee ?? 200;
  // Extended chem film price for this part. The $200 minimum is a quote-level lot fee (see routes/price.js).
  const chemFilmCalculated = round2(totalArea * quantity * chemFilmRate);
  const chemFilmCharge = chemFilmRequested ? chemFilmCalculated : 0;

  // Marking / special packaging required by the customer's document (rates configurable, default 0).
  // Part marking is charged once per quote (routes/price.js), so it adds nothing to the part's own price.
  const partMarkApplied = part.partMark === true;
  const partMarkCost = 0;
  const pkgRate = Number(rc.extras?.packagingPerPart) || 0;
  const packagingApplied = Boolean(part.packagingNote);
  const packagingCost = packagingApplied ? round2(pkgRate) : 0;

  const adjustments = {
    partMarking: {
      applied: partMarkApplied,
      cost: partMarkCost,
      text: partMarkApplied ? "Required - charged once per quote" : "Not required",
    },
    packaging: {
      applied: packagingApplied,
      cost: packagingCost,
      text: !packagingApplied
        ? "Standard"
        : pkgRate > 0
          ? `+$${packagingCost.toFixed(2)} per piece`
          : "Special packaging required - rate not set ($0.00)",
    },
    chemFilm: {
      applied: chemFilmRequested,
      charge: chemFilmCharge,
      lotFee: chemFilmMinFee,
      ratePerSqIn: chemFilmRate,
      text: chemFilmRequested
        ? `YES – $${chemFilmCharge.toFixed(2)}`
        : "NO",
    },
    rushOrder: {
      cost: rushOrderCost,
      pct: rushPct * 100,
      text: `+$${rushOrderCost.toFixed(2)} (${(rushPct * 100).toFixed(1)}%)`,
    },
    setupExtraWork: {
      cost: setupCost,
      pct: setupPct * 100,
      text: `+$${setupCost.toFixed(2)} (${(setupPct * 100).toFixed(1)}%)`,
    },
    shipping: {
      cost: shippingCost,
      pct: 0,
      text: `+$${shippingCost.toFixed(2)} (0%)`,
    },
    discount: {
      cost: discountCost,
      pct: discountPct * 100,
      text: `-$${discountCost.toFixed(2)} (${(discountPct * 100).toFixed(1)}%)`,
    },
    overheadProfit: {
      cost: overheadProfitCost,
      pct: overheadPct * 100,
      text: `+$${overheadProfitCost.toFixed(2)} (${(overheadPct * 100).toFixed(1)}%)`,
    },
  };

  const calculatedUnitPrice = round2(directCost + rushOrderCost + setupCost + shippingCost - discountCost + overheadProfitCost + partMarkCost + packagingCost);
  const estimatedPricePerUnit = calculatedUnitPrice;
  // Operator chose to reuse the last confirmed price for this customer + part (see Odoo cross-check).
  const lastQuotedOverride = Number(part.priceOverrideUnit);
  const useLastQuoted =
    part.priceSource && part.priceSource !== "QP_ESTIMATE" && lastQuotedOverride > 0;
  const pricePerUnit = useLastQuoted ? round2(lastQuotedOverride) : estimatedPricePerUnit;
  const totalLineItem = round2(pricePerUnit * quantity);

  // --- Pricing Summary for UI ---
  const summary = {
    processLabel,
    cerakoteWithoutMasking: fmtRate(coatRate),
    cerakoteWithMasking: fmtRate(coatRate + maskingRate),
    maskingExtra: fmtRate(maskingRate),
    mediaBlasting: "Included ($0.00/SI)",
    chemFilm: `$${(chemFilmRate * SQ_IN_PER_SQ_FT).toFixed(2)}/SF`,
    pricePerUnit: `$${pricePerUnit.toFixed(2)}`,
    totalLineItem: `$${totalLineItem.toFixed(2)}`,
  };

  return {
    priced: true,
    partNumber: part.partNumber ?? null,
    partName: part.partName ?? null,
    quantity,
    quantityAssumed,
    totalArea,
    directCost,
    pricePerUnit,
    totalLineItem,
    priceSource: useLastQuoted ? part.priceSource : "QP_ESTIMATE",
    estimatedPricePerUnit,
    breakdown: {
      masking,
      mediaBlasting,
      coating,
    },
    adjustments,
    summary,
    rates: {
      coatingPerSi: coatRate,
      maskingPerSi: maskingRate,
      defaultCoatingPerSi: coatRateDefault,
      defaultMaskingPerSi: coatRateDefault * maskPct,
      rateClass,
      coatingOverridden: coatOverride !== null,
      maskingOverridden: maskOverride !== null,
    },
    totals: {
      baseCost: directCost,
      calculatedPrice: calculatedUnitPrice,
      pricePerUnit,
      totalLineItem,
    },
  };
}

const SQ_IN_PER_SQ_FT = 144;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

