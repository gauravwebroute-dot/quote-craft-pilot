import test from "node:test";
import assert from "node:assert/strict";
import { stripRevisionSuffix } from "./partNumber.js";

test("removes the revision appended to the part number", () => {
  assert.equal(stripRevisionSuffix("164-3579-920 A", "A"), "164-3579-920");
  assert.equal(stripRevisionSuffix("164-3579-920-A", "REV A"), "164-3579-920");
});
test("leaves other part numbers alone", () => {
  assert.equal(stripRevisionSuffix("164-3579-920", "A"), "164-3579-920");
  assert.equal(stripRevisionSuffix("117-0018-001", "0"), "117-0018-001");
  assert.equal(stripRevisionSuffix("164-3579-920 B", "A"), "164-3579-920 B");
  assert.equal(stripRevisionSuffix(null, "A"), null);
});
