const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ValidationError,
  validateEquipment,
  parseEquipmentId
} = require("../lib/validation");

const validEquipment = {
  name: "Oscilloscope",
  category: "Measurement",
  serial: "SN-1042",
  status: "available",
  notes: "Calibration due soon"
};

test("validates and trims equipment fields", () => {
  const equipment = validateEquipment({
    ...validEquipment,
    name: "  Oscilloscope  ",
    serial: "  SN-1042 "
  });

  assert.equal(equipment.name, "Oscilloscope");
  assert.equal(equipment.serial, "SN-1042");
});

test("normalizes omitted optional fields to null", () => {
  const equipment = validateEquipment({
    name: "Oscilloscope",
    category: "Measurement",
    status: "available"
  });

  assert.equal(equipment.serial, null);
  assert.equal("location" in equipment, false);
  assert.equal(equipment.notes, null);
});

test("rejects invalid category, status, and oversized name", () => {
  assert.throws(
    () => validateEquipment({
      ...validEquipment,
      name: "x".repeat(81),
      category: "Unknown",
      status: "broken"
    }),
    error => {
      assert.ok(error instanceof ValidationError);
      assert.deepEqual(Object.keys(error.details).sort(), ["category", "name", "status"]);
      return true;
    }
  );
});

test("partial status updates require a valid status", () => {
  assert.deepEqual(
    validateEquipment({ status: "in_use" }, { allowPartial: true }),
    { status: "in_use" }
  );
  assert.throws(
    () => validateEquipment({ name: "Ignored" }, { allowPartial: true }),
    ValidationError
  );
});

test("parses only positive safe integer equipment IDs", () => {
  assert.equal(parseEquipmentId("12"), 12);
  assert.equal(parseEquipmentId("0"), null);
  assert.equal(parseEquipmentId("-1"), null);
  assert.equal(parseEquipmentId("1.2"), null);
  assert.equal(parseEquipmentId("9007199254740992"), null);
});
