const { randomBytes, scrypt: derive, timingSafeEqual, createHash } = require("node:crypto");
const { promisify } = require("node:util");
const scrypt = promisify(derive);
const token = () => randomBytes(32).toString("hex");
const digest = value => createHash("sha256").update(value).digest("hex");
async function hashPassword(password) {
  if (typeof password !== "string" || password.length === 0 || password.length > 128) {
    const error = new Error("Enter a password (maximum 128 characters)."); error.status = 400; throw error;
  }
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await scrypt(password, salt, 64)).toString("hex");
}
async function verifyPassword(password, hash) {
  if (typeof password !== "string" || password.length > 128) return false;
  const [salt, expected] = hash.split(":");
  const actual = await scrypt(password, salt, 64);
  return timingSafeEqual(Buffer.from(expected, "hex"), actual);
}
module.exports = { token, digest, hashPassword, verifyPassword };
