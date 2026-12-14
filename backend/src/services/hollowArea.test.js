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

test("flat plate with thickness adds edges and hole walls", () => {
  const plate = { shapeType: "flat_plate", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, overallHeightIn: 0.5, holes: [] };
  const base = calculateSurfaceArea(plate).areaSqIn; // 2*50 + 2*15*0.5 = 115
  assert.equal(base, 115);
  const withHoles = calculateSurfaceArea({ ...plate, holes: [{ diameterIn: 0.25, count: 10 }] }).areaSqIn;
  // each hole: +pi*0.25*0.5 - 2*pi*0.125^2 = 0.3927 - 0.0982 = +0.2945
  assert.ok(Math.abs(withHoles - (115 + 10 * 0.2945)) < 0.05, `got ${withHoles}`);
});

test("flat plate without thickness keeps the old behaviour", () => {
  const r = calculateSurfaceArea({ shapeType: "flat_plate", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, holes: [] });
  assert.equal(r.areaSqIn, 100);
});

test("hole array walls are added on top of the envelope", () => {
  const plate = { shapeType: "flat_plate", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, overallHeightIn: 0.5, holes: [] };
  const base = calculateSurfaceArea(plate).areaSqIn;
  const r = calculateSurfaceArea({ ...plate, holeArrays: [{ diameterIn: 0.1, count: 1000, depthIn: 0.5 }] });
  const expected = base + 1000 * (Math.PI * 0.1 * 0.5 - 2 * Math.PI * 0.05 ** 2);
  assert.ok(Math.abs(r.areaSqIn - expected) < 0.05, `got ${r.areaSqIn} expected ${expected}`);
  assert.equal(r.confidence, "LOW-MEDIUM");
  assert.match(r.method, /hole-pattern walls/);
});

test("hole array without depth is flagged, not guessed", () => {
  const plate = { shapeType: "flat_plate", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, overallHeightIn: 0.5, holes: [] };
  const base = calculateSurfaceArea(plate).areaSqIn;
  const r = calculateSurfaceArea({ ...plate, holeArrays: [{ diameterIn: 0.1, count: 1000, depthIn: null }] });
  assert.equal(r.areaSqIn, base);
  assert.match(r.reasoningSummary, /depth is unknown/);
});

test("masked or plugged hole array walls are not counted", () => {
  const plate = { shapeType: "flat_plate", source: "EXPLICIT_CALLOUT", overallLengthIn: 10, overallWidthIn: 5, overallHeightIn: 0.5, holes: [] };
  const base = calculateSurfaceArea(plate).areaSqIn;
  const r = calculateSurfaceArea({ ...plate, holeArrays: [{ diameterIn: 0.1, count: 1000, depthIn: 0.5, masked: true }] });
  assert.equal(r.areaSqIn, base);
  assert.match(r.reasoningSummary, /masked or plugged/);
});
