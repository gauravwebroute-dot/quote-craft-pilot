import test from "node:test";
import assert from "node:assert/strict";
import { calculateSurfaceArea } from "./areaCalculator.js";

const box = { shapeType: "complex_folded", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, overallHeightIn: 2 };

test("solid bounding box counts the outside only", () => {
  const r = calculateSurfaceArea({ ...box, isHollow: false });
  assert.equal(r.areaSqIn, 160);
});

test("hollow part counts inside + outside and is flagged approximate", () => {
  const r = calculateSurfaceArea({ ...box, isHollow: true });
  assert.equal(r.areaSqIn, 320);
  assert.equal(r.confidence, "LOW-MEDIUM");
  assert.match(r.reasoningSummary, /review/i);
});

test("unknown hollow flag behaves like before", () => {
  assert.equal(calculateSurfaceArea({ ...box, isHollow: null }).areaSqIn, 160);
});
