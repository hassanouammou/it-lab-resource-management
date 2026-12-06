const CATEGORIES = new Set([
  "Measurement",
  "Computing",
  "Optics",
  "Chemistry",
  "Safety",
  "Other"
]);

const STATUSES = new Set([
  "available",
  "in_use",
  "maintenance",
  "out"
]);

class ValidationError extends Error {
  constructor(details) {
    super("The request contains invalid fields.");
    this.name = "ValidationError";
    this.details = details;
  }
}

function validateEquipment(input, { allowPartial = false, categories = CATEGORIES } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError({ body: "A JSON object is required." });
  }

  const errors = {};
  if(Object.prototype.hasOwnProperty.call(input,"location"))errors.location="Equipment location is no longer used.";
  const equipment = {};
  const fields = ["name", "category", "serial", "status", "notes"];

  if (allowPartial && !Object.prototype.hasOwnProperty.call(input, "status")) {
    errors.status = "Status is required.";
  }

  for (const field of fields) {
    if (allowPartial && !Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }

    const value = input[field];
    if (field === "name") {
      if (typeof value !== "string" || !value.trim()) {
        errors.name = "Name is required.";
      } else if (value.trim().length > 80) {
        errors.name = "Name must be 80 characters or fewer.";
      } else {
        equipment.name = value.trim();
      }
    } else if (field === "category") {
      if (typeof value !== "string" || !categories.has(value)) {
        errors.category = "Choose a valid equipment category.";
      } else {
        equipment.category = value;
      }
    } else if (field === "status") {
      if (typeof value !== "string" || !STATUSES.has(value)) {
        errors.status = "Choose a valid equipment status.";
      } else {
        equipment.status = value;
      }
    } else if (["serial", "notes"].includes(field)) {
      const maxLength = field === "serial" ? 40 : 200;
      if (value !== undefined && value !== null && typeof value !== "string") {
        errors[field] = `${field} must be a string.`;
      } else if (typeof value === "string" && value.trim().length > maxLength) {
        errors[field] = `${field} must be ${maxLength} characters or fewer.`;
      } else {
        equipment[field] = typeof value === "string" && value.trim() ? value.trim() : null;
      }
    }
  }

  if (Object.keys(errors).length) {
    throw new ValidationError(errors);
  }

  return equipment;
}

function parseEquipmentId(value) {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

module.exports = { ValidationError, validateEquipment, parseEquipmentId };
