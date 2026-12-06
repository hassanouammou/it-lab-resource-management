const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const SCHEMA_PATH = path.join(__dirname, "schema.sql");

function createSqliteRepository(dbPath) {
  const target = dbPath || process.env.SQLITE_PATH || path.join(__dirname, "..", "data", "labinventory.db");
  const inMemory = target === ":memory:";
  if (!inMemory) {
    fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  }

  const db = new DatabaseSync(inMemory ? ":memory:" : path.resolve(target));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(fs.readFileSync(SCHEMA_PATH, "utf8")); // includes PRAGMA foreign_keys = ON

  require("./migrations")(db);

  const nowMs = () => Date.now();

  const selectAll = db.prepare("SELECT * FROM Equipment ORDER BY Id DESC");
  const selectOne = db.prepare("SELECT * FROM Equipment WHERE Id = ?");
  const selectHistory = db.prepare(
    "SELECT Status, ChangedAt FROM EquipmentStatusHistory WHERE EquipmentId = ? ORDER BY ChangedAt ASC, Id ASC"
  );
  const insertEquipment = db.prepare(
    `INSERT INTO Equipment (Name, Category, SerialNumber, Status, Notes, CreatedAt, UpdatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertHistory = db.prepare(
    "INSERT INTO EquipmentStatusHistory (EquipmentId, Status, ChangedAt) VALUES (?, ?, ?)"
  );
  const updateStatus = db.prepare("UPDATE Equipment SET Status = ?, UpdatedAt = ? WHERE Id = ?");
  const deleteEquipment = db.prepare("DELETE FROM Equipment WHERE Id = ?");

  function toEquipment(row) {
    return {
      id: row.Id,
      name: row.Name,
      category: row.Category,
      serial: row.SerialNumber,
      status: row.Status,
      notes: row.Notes,
      updated: row.UpdatedAt,
      history: selectHistory.all(row.Id).map(h => ({ status: h.Status, at: h.ChangedAt }))
    };
  }

  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  const repository = {
    driver: "sqlite",

    async init() {},

    async health() {
      db.prepare("SELECT 1 AS ok").get();
    },

    async list() {
      return selectAll.all().map(toEquipment);
    },

    async create(e) {
      return transaction(() => {
        const t = nowMs();
        const { lastInsertRowid } = insertEquipment.run(
          e.name, e.category, e.serial ?? null, e.status, e.notes ?? null, t, t
        );
        insertHistory.run(lastInsertRowid, e.status, t);
        return toEquipment(selectOne.get(lastInsertRowid));
      });
    },

    async setStatus(id, status) {
      return transaction(() => {
        const current = selectOne.get(id);
        if (!current) return null;
        if (current.Status !== status) {
          const t = nowMs();
          updateStatus.run(status, t, id);
          insertHistory.run(id, status, t);
        }
        return toEquipment(selectOne.get(id));
      });
    },

    async remove(id) {
      return transaction(() => {
        db.prepare("DELETE FROM Stock WHERE EquipmentId=?").run(id);
        return deleteEquipment.run(id).changes > 0;
      });
    },

    async close() {
      db.close();
    }
  };
  return require("./management-repository")(db, repository, transaction);
}

module.exports = { createSqliteRepository };
