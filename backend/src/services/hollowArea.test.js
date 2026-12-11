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

const slab = { shapeType: "complex_folded", source: "EXPLICIT_CALLOUT", overallLengthIn: 31.64, overallWidthIn: 15.87, overallHeightIn: 1 };

test("a thin plate claimed hollow is treated as a plate (outer envelope)", () => {
  const r = calculateSurfaceArea({ ...slab, isHollow: true });
  assert.ok(Math.abs(r.areaSqIn - 1099) < 2, `got ${r.areaSqIn}`);
  assert.match(r.method, /plate envelope/);
});

test("a rectangular plate claimed cylindrical is treated as a plate", () => {
  const r = calculateSurfaceArea({ ...slab, shapeType: "cylindrical", diameterIn: 31.64, isHollow: false });
  assert.ok(Math.abs(r.areaSqIn - 1099) < 2);
});

test("a thick hollow box is still counted inside and out", () => {
  const r = calculateSurfaceArea({ ...box, isHollow: true });
  assert.equal(r.areaSqIn, 320);
});
