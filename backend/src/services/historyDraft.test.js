import test from "node:test";
import assert from "node:assert/strict";
import { buildPricingHistory, pickLastQuoted } from "./odooCrossCheck.js";
import { calculatePartPrice } from "./pricingEngine.js";
import { DEFAULT_RATE_CARD as defaultRateCard } from "../config/rateCard.js";

const quotes = [
  { id: 1, quoteName: "S00010", saleOrderId: 10, unitPrice: 50, quantity: 5, orderDate: "2026-11-01", confirmed: true, status: "Sales Order" },
  { id: 2, quoteName: "S00020", saleOrderId: 20, unitPrice: 55, quantity: 5, orderDate: "2026-12-01", confirmed: false, status: "Quotation" },
];

test("history lists draft quotes too, flagged as not confirmed", () => {
  const h = buildPricingHistory(quotes, { name: "ACME" });
  assert.equal(h.length, 2);
  assert.equal(h.find((r) => r.saleOrderId === 20).confirmed, false);
  assert.equal(h.find((r) => r.saleOrderId === 10).confirmed, true);
});

test("last quoted never offers a draft", () => {
  assert.equal(pickLastQuoted(quotes, {}, {}).saleOrderId, 10);
});

test("an unpriced part still reports its rate class", () => {
  const r = calculatePartPrice({ partNumber: "X", quantity: 2 }, defaultRateCard);
  assert.equal(r.priced, false);
  assert.ok(typeof r.rateClass === "string");
});

test("missing quantity is priced as one piece and flagged as assumed", () => {
  const r = calculatePartPrice({ partNumber: "X", totalSurfaceAreaSqIn: 100, quantity: null }, defaultRateCard);
  assert.equal(r.priced, true);
  assert.equal(r.quantity, 1);
  assert.equal(r.quantityAssumed, true);
});
