/**
 * Deterministic surface-area calculation from extracted `dimensions` data
 * conforming to PRD v4: Surface Area Estimation Policy (MANDATORY).
 *
 * Estimation Order:
 * 1. Drawing-stated area (HIGH 90-100%)
 * 2. CAD-derived area (HIGH 90-100%)
 * 3. Dimension-based calculation (MEDIUM-HIGH 70-89%)
 * 4. Geometry estimation (MEDIUM 50-69%)
 * 5. BOM-assisted estimation (LOW-MEDIUM 30-49%)
 * 6. Visual estimation from drawings, screenshots, PDFs, photos, or reference images (LOW <30%)
 *
 * The system must ALWAYS return a surface area value. Returning NULL, UNKNOWN,
 * or empty area values is not allowed under any circumstance.
 */

/**
 * @param {object|null} dims - the `dimensions` object from one extracted part
 * @param {number|null} [modelFallbackArea] - area provided by vision model if dimension callouts were absent
 * @returns {{ computed: boolean, areaSqIn: number, confidence: "HIGH"|"MEDIUM-HIGH"|"MEDIUM"|"LOW-MEDIUM"|"LOW", method: string, reasoningSummary: string }}
 */
/**
 * A thin rectangular slab (thickness <= 10% of the other two sizes) is a plate, not a tube, ring or enclosure.
 * Models that only had the drawing text invented hollow ducts and discs for such parts (area varied 1,050 -
 * 2,198 SI on the same drawing), so a "hollow" or "cylindrical" reading of a plate-like envelope is overridden
 * and the outer envelope is used instead (flagged for review).
 */
function plateOverride(dims) {
  if (!dims || !hasPositive(dims.overallLengthIn, dims.overallWidthIn, dims.overallHeightIn)) return null;
  const sizes = [dims.overallLengthIn, dims.overallWidthIn, dims.overallHeightIn].sort((a, b) => a - b);
  const [t, mid, big] = sizes;
  if (t > 0.1 * mid) return null;
  const notRound = Math.abs(dims.overallLengthIn - dims.overallWidthIn) / big > 0.05;
  const claimedHollow = dims.isHollow === true;
  const claimedRound = dims.shapeType === "cylindrical" && notRound;
  if (!claimedHollow && !claimedRound) return null;
  const outer = 2 * (sizes[0] * sizes[1] + sizes[0] * sizes[2] + sizes[1] * sizes[2]);
  return {
    computed: true,
    areaSqIn: round2(outer),
    confidence: "MEDIUM",
    method: "Step 4: Geometry estimation (plate envelope)",
    reasoningSummary: `Overall size ${round2(big)}" × ${round2(mid)}" × ${round2(t)}" is a thin plate, so it was not treated as ${claimedHollow ? "hollow" : "round"}. Outer envelope area used; holes, pockets and hole walls are not included. Please review.`,
  };
}

/**
 * Inner walls of repeated hole patterns: per hole pi*d*depth, minus the two face openings 2*pi*r^2.
 * Added on top of any envelope result. Needs a stated depth; without it the pattern is only flagged.
 */
function withHoleArrays(result, dims) {
  const arrays = (dims?.holeArrays ?? []).filter((a) => Number(a?.diameterIn) > 0 && Number(a?.count) > 0);
  if (!arrays.length || !result?.computed) return result;
  let extra = 0;
  const notes = [];
  for (const a of arrays) {
    if (a.masked === true) {
      notes.push(`${Number(a.count)} holes Ø${round2(Number(a.diameterIn))}" are masked or plugged, so their walls are not coated and not included`);
      continue;
    }
    const d = Number(a.diameterIn);
    const n = Math.min(Number(a.count), 50000);
    const depth = Number(a.depthIn);
    if (depth > 0) {
      const add = n * (Math.PI * d * depth - 2 * Math.PI * (d / 2) ** 2);
      extra += add;
      notes.push(`${n} holes Ø${round2(d)}" × ${round2(depth)}" deep add ${round2(add)} sq in of inner wall`);
    } else {
      notes.push(`${n} holes Ø${round2(d)}" were found but their depth is unknown, so their walls are not included`);
    }
  }
  if (extra <= 0) {
    return { ...result, reasoningSummary: `${result.reasoningSummary} Hole pattern: ${notes.join("; ")}. Please review.` };
  }
  return {
    ...result,
    areaSqIn: round2(result.areaSqIn + extra),
    confidence: "LOW-MEDIUM",
    method: `${result.method} + hole-pattern walls`,
    reasoningSummary: `${result.reasoningSummary} Hole pattern (counts are an AI estimate): ${notes.join("; ")}. Please review.`,
  };
}

export function calculateSurfaceArea(dims, modelFallbackArea = null) {
  return withHoleArrays(calculateBaseArea(dims, modelFallbackArea), dims);
}

function calculateBaseArea(dims, modelFallbackArea = null) {
  const plate = plateOverride(dims);
  if (plate) return plate;
  // Tier 3: Dimension-based calculation on explicit flat plate
  if (dims?.shapeType === "flat_plate" && hasPositive(dims.overallLengthIn, dims.overallWidthIn)) {
    let area = dims.overallLengthIn * dims.overallWidthIn * 2; // two sides of sheet
    // With a known thickness the plate also has edge faces and every through hole has an inner wall:
    //   + 2(L+W)t   + count * (pi*d*t - 2*pi*r^2) per hole group (wall added, the two face openings removed).
    // Without a thickness only the face openings are removed (previous behaviour).
    const t = Number(dims.overallHeightIn);
    const hasThickness =
      t > 0 && t <= 0.5 * Math.min(dims.overallLengthIn, dims.overallWidthIn);
    if (hasThickness) area += 2 * (dims.overallLengthIn + dims.overallWidthIn) * t;
    const holeNet = (dims.holes ?? []).reduce((sum, h) => {
      const d = Number(h.diameterIn);
      const n = h.count || 1;
      if (!(d > 0)) return sum;
      const faces = Math.PI * (d / 2) ** 2 * 2;
      const wall = hasThickness ? Math.PI * d * t : 0;
      return sum + n * (faces - wall);
    }, 0);
    area = Math.max(0.1, area - holeNet);

    const isExplicit = dims.source === "EXPLICIT_CALLOUT";
    const confidence = isExplicit ? "MEDIUM-HIGH" : "MEDIUM";
    const method = isExplicit
      ? "Step 3: Dimension-based calculation"
      : "Step 4: Geometry estimation";

    return {
      computed: true,
      areaSqIn: round2(area),
      confidence,
      method,
      reasoningSummary: `${method} used for flat plate (${dims.overallLengthIn}" × ${dims.overallWidthIn}"${hasThickness ? ` × ${t}" thick, edges and hole walls included` : ""}). Higher-priority drawing-stated/CAD area unavailable.`,
    };
  }

  // Tier 3: Dimension-based calculation on cylindrical part
  if (dims?.shapeType === "cylindrical" && hasPositive(dims.diameterIn, dims.overallHeightIn)) {
    // lateral surface + 2 circular end faces
    const radius = dims.diameterIn / 2;
    const lateralArea = Math.PI * dims.diameterIn * dims.overallHeightIn;
    const endFaces = 2 * Math.PI * radius ** 2;
    const area = lateralArea + endFaces;

    const isExplicit = dims.source === "EXPLICIT_CALLOUT";
    const confidence = isExplicit ? "MEDIUM-HIGH" : "MEDIUM";
    const method = isExplicit
      ? "Step 3: Dimension-based calculation"
      : "Step 4: Geometry estimation";

    return {
      computed: true,
      areaSqIn: round2(area),
      confidence,
      method,
      reasoningSummary: `${method} used for cylinder (π × ${dims.diameterIn}" dia × ${dims.overallHeightIn}" length + end faces). Higher-priority drawing-stated/CAD area unavailable.`,
    };
  }

  // Tier 3 / 4: Flat pattern or complex folded bounding box
  if (dims?.shapeType === "complex_folded") {
    if (dims.source === "FLAT_PATTERN_VIEW" && hasPositive(dims.overallLengthIn, dims.overallWidthIn)) {
      const area = dims.overallLengthIn * dims.overallWidthIn * 2;
      return {
        computed: true,
        areaSqIn: round2(area),
        confidence: "MEDIUM-HIGH",
        method: "Step 3: Dimension-based calculation (Flat-Pattern View)",
        reasoningSummary: "Flat-pattern unfolded view dimensions available. Calculated 2-sided surface area.",
      };
    }

    if (hasPositive(dims.overallLengthIn, dims.overallWidthIn, dims.overallHeightIn)) {
      const { overallLengthIn: l, overallWidthIn: w, overallHeightIn: h } = dims;
      const outer = 2 * (l * w + l * h + w * h);
      if (dims.isHollow === true) {
        // Hollow parts are coated inside and out. Counting the inside as equal to the outside is a
        // deliberately generous approximation (wall thickness ignored) - flagged for review.
        return {
          computed: true,
          areaSqIn: round2(outer * 2),
          confidence: "LOW-MEDIUM",
          method: "Step 4: Geometry estimation (Hollow, inside + outside)",
          reasoningSummary: `Part appears hollow. Outside bounding-box area of ${round2(outer)} sq in (${l}" × ${w}" × ${h}") was doubled to include the inside surface. Approximate - please review.`,
        };
      }
      const area = outer;
      return {
        computed: true,
        areaSqIn: round2(area),
        confidence: "MEDIUM",
        method: "Step 4: Geometry estimation (Bounding Box)",
        reasoningSummary: `Geometry bounding box estimate (${l}" × ${w}" × ${h}") used because unfolded flat pattern and CAD-derived areas were unavailable.`,
      };
    }
  }

  // Tier 5: BOM-assisted estimation or Visual reference object
  if (dims?.source === "VISUAL_ESTIMATE_FROM_REFERENCE" && dims.referenceObjectUsed) {
    const fallbackArea = hasPositive(modelFallbackArea) ? modelFallbackArea : 10.0;
    return {
      computed: true,
      areaSqIn: round2(fallbackArea),
      confidence: "LOW-MEDIUM",
      method: "Step 5: BOM-assisted estimation",
      reasoningSummary: `Area estimated using visible hardware reference: "${dims.referenceObjectUsed}". Higher-priority dimension callouts were absent.`,
    };
  }

  // Tier 6: Visual estimation from drawing / model fallback (MANDATORY fallback - area must NEVER be null)
  const finalArea = hasPositive(modelFallbackArea) ? modelFallbackArea : 10.0;
  return {
    computed: true,
    areaSqIn: round2(finalArea),
    confidence: "LOW",
    method: "Step 6: Visual estimation from drawing",
    reasoningSummary: "Step 6 Visual estimation used per mandatory estimation policy. Neither explicit dimension callouts nor CAD models were present in the drawing.",
  };
}

function hasPositive(...values) {
  return values.every((value) => typeof value === "number" && !isNaN(value) && value > 0);
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}


/**
 * Optional multiplier for bends / flanges / jogs that a flat L x W envelope does not capture.
 * 1.00 = no allowance (plain 2 faces + edges). Only an explicit choice (SOW_BENT_FACTOR env, or the
 * estimator in the UI) raises it - it is never added silently.
 */
export const DEFAULT_BENT_FACTOR = (() => {
  const n = Number(process.env.SOW_BENT_FACTOR);
  return Number.isFinite(n) && n >= 1 && n <= 3 ? n : 1;
})();

/**
 * Surface-area estimate for parts described only by a customer scope of work (no drawing).
 * Sheet part: two faces + perimeter edge, optionally scaled by a flange allowance (default 1.00 = none).
 * area = (2 x L x W + 2 x (L + W) x t) x bentFactor
 *
 * @param {{lengthIn:number,widthIn:number,thicknessIn?:number|null}} dims  inches
 * @param {number} [bentFactor]
 */
export function estimateSowArea(dims, bentFactor = DEFAULT_BENT_FACTOR) {
  if (!hasPositive(dims?.lengthIn, dims?.widthIn)) return null;
  const factor = Number.isFinite(bentFactor) && bentFactor >= 1 ? bentFactor : DEFAULT_BENT_FACTOR;
  const t = hasPositive(dims.thicknessIn) ? dims.thicknessIn : 0;
  const faces = 2 * dims.lengthIn * dims.widthIn;
  const edges = 2 * (dims.lengthIn + dims.widthIn) * t;
  const flat = faces + edges;
  const area = round2(flat * factor);
  return {
    computed: true,
    areaSqIn: area,
    flatAreaSqIn: round2(flat),
    bentFactor: factor,
    confidence: "MEDIUM",
    method: factor === 1 ? "SOW dimension estimate (2 faces + edges)" : `SOW dimension estimate (2 faces + edges x flange allowance ${factor})`,
    reasoningSummary: `Estimated from scope-of-work size ${dims.lengthIn}" x ${dims.widthIn}"${t ? ` x ${t}" thick` : ""}: 2 faces + edges = ${round2(flat)} sq in${factor === 1 ? "" : `, x flange allowance ${factor} = ${area} sq in`}. No drawing/flat pattern was provided, so this is an estimate from the stated envelope size - review and adjust if needed.`,
  };
}
