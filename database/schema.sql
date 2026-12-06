PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS Equipment (
    Id INTEGER PRIMARY KEY AUTOINCREMENT,
    Name TEXT NOT NULL CHECK (length(trim(Name)) BETWEEN 1 AND 80),
    Category TEXT NOT NULL,
    SerialNumber TEXT CHECK (length(SerialNumber) <= 40),
    Status TEXT NOT NULL CHECK (Status IN ('available', 'in_use', 'maintenance', 'out')),
    Notes TEXT CHECK (length(Notes) <= 200),
    Lot TEXT CHECK (length(Lot) <= 40),
    ArticleNumber TEXT CHECK (length(ArticleNumber) <= 40),
    CreatedAt INTEGER NOT NULL,
    UpdatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS EquipmentStatusHistory (
    Id INTEGER PRIMARY KEY AUTOINCREMENT,
    EquipmentId INTEGER NOT NULL REFERENCES Equipment(Id) ON DELETE CASCADE,
    Status TEXT NOT NULL CHECK (Status IN ('available', 'in_use', 'maintenance', 'out')),
    ChangedAt INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS IX_EquipmentStatusHistory_EquipmentId_ChangedAt
    ON EquipmentStatusHistory (EquipmentId, ChangedAt, Id);


CREATE TABLE IF NOT EXISTS Users (
  Id INTEGER PRIMARY KEY, Name TEXT NOT NULL, Email TEXT NOT NULL COLLATE NOCASE,
  PasswordHash TEXT NOT NULL, Role TEXT NOT NULL CHECK(Role IN ('admin','manager','student','teacher')),
  Active INTEGER NOT NULL DEFAULT 1 CHECK(Active IN (0,1)),
  FirstName TEXT NOT NULL DEFAULT '', LastName TEXT NOT NULL DEFAULT '',
  AccountStatus TEXT NOT NULL DEFAULT 'active' CHECK(AccountStatus IN ('pending','active','rejected','deactivated')),
  DecisionNote TEXT NOT NULL DEFAULT '', DeletedAt INTEGER, CreatedAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS Sessions (
  TokenHash TEXT PRIMARY KEY, UserId INTEGER NOT NULL REFERENCES Users(Id),
  Csrf TEXT NOT NULL, ExpiresAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS Stock (
  EquipmentId INTEGER PRIMARY KEY REFERENCES Equipment(Id), Quantity INTEGER NOT NULL DEFAULT 1 CHECK(Quantity>=0),
  Maintenance INTEGER NOT NULL DEFAULT 0 CHECK(Maintenance>=0), Missing INTEGER NOT NULL DEFAULT 0 CHECK(Missing>=0),
  QuantityVerified INTEGER NOT NULL DEFAULT 0 CHECK(QuantityVerified IN (0,1)),
  Unavailable INTEGER NOT NULL DEFAULT 0 CHECK(Unavailable>=0), Archived INTEGER NOT NULL DEFAULT 0 CHECK(Archived IN (0,1)),
  CHECK(Maintenance+Missing+Unavailable<=Quantity)
);
INSERT OR IGNORE INTO Stock (EquipmentId, Maintenance, Missing, Unavailable)
SELECT Id, CASE WHEN Status='maintenance' THEN 1 ELSE 0 END,
CASE WHEN Status='out' THEN 1 ELSE 0 END, CASE WHEN Status='in_use' THEN 1 ELSE 0 END FROM Equipment;
CREATE TABLE IF NOT EXISTS BorrowRequests (
  Id INTEGER PRIMARY KEY, StudentId INTEGER NOT NULL REFERENCES Users(Id),
  Status TEXT NOT NULL DEFAULT 'pending' CHECK(Status IN ('pending','approved','borrowed','completed','rejected','cancelled','expired')),
  Kind TEXT NOT NULL DEFAULT 'student' CHECK(Kind IN ('student','teaching')),
  TeachingDetails TEXT NOT NULL DEFAULT '{}',
  StudyDetails TEXT NOT NULL DEFAULT '{}',
  Purpose TEXT NOT NULL, DueAt INTEGER NOT NULL, CollectionUntil INTEGER,
  CreatedAt INTEGER NOT NULL, UpdatedAt INTEGER NOT NULL, DecisionNote TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS RequestItems (
  RequestId INTEGER NOT NULL REFERENCES BorrowRequests(Id), EquipmentId INTEGER NOT NULL REFERENCES Equipment(Id),
  Quantity INTEGER NOT NULL CHECK(Quantity>0), Good INTEGER NOT NULL DEFAULT 0 CHECK(Good>=0),
  Damaged INTEGER NOT NULL DEFAULT 0 CHECK(Damaged>=0), Missing INTEGER NOT NULL DEFAULT 0 CHECK(Missing>=0),
  PRIMARY KEY(RequestId, EquipmentId), CHECK(Good+Damaged+Missing<=Quantity)
);
CREATE TABLE IF NOT EXISTS Returns (
  Id INTEGER PRIMARY KEY, RequestId INTEGER NOT NULL REFERENCES BorrowRequests(Id),
  EquipmentId INTEGER NOT NULL REFERENCES Equipment(Id), Good INTEGER NOT NULL, Damaged INTEGER NOT NULL,
  Missing INTEGER NOT NULL, Note TEXT NOT NULL, ActorId INTEGER NOT NULL REFERENCES Users(Id),
  At INTEGER NOT NULL, MissingResolved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS Audit (
  Id INTEGER PRIMARY KEY, ActorId INTEGER REFERENCES Users(Id), Action TEXT NOT NULL,
  RequestId INTEGER REFERENCES BorrowRequests(Id), EquipmentId INTEGER REFERENCES Equipment(Id),
  Details TEXT NOT NULL, At INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS Settings (Id INTEGER PRIMARY KEY CHECK(Id=1), BorrowLimit INTEGER NOT NULL CHECK(BorrowLimit BETWEEN 1 AND 1000), CollectionHours INTEGER NOT NULL CHECK(CollectionHours BETWEEN 1 AND 168));
INSERT OR IGNORE INTO Settings VALUES(1,5,48);
CREATE INDEX IF NOT EXISTS IX_Request_StudentStatus ON BorrowRequests(StudentId,Status);
CREATE INDEX IF NOT EXISTS IX_Audit_At ON Audit(At);
CREATE INDEX IF NOT EXISTS IX_Session_Expiry ON Sessions(ExpiresAt);
