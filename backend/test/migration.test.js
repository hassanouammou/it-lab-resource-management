const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {createSqliteRepository}=require('../../database/sqlite-repository');
const {backupDatabase}=require('../lib/backup');
test('legacy inventory migrates without losing equipment or history; backups preserve data',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'it-lab-migration-'));const filename=path.join(directory,'inventory.db');let repo;
 try{
  const old=new DatabaseSync(filename);old.exec(fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8').split('CREATE TABLE IF NOT EXISTS Users')[0]);
  for(const status of ['available','maintenance','out','in_use']){const result=old.prepare("INSERT INTO Equipment(Name,Category,Status,CreatedAt,UpdatedAt) VALUES(?,'Other',?,1,1)").run(status,status);old.prepare('INSERT INTO EquipmentStatusHistory(EquipmentId,Status,ChangedAt) VALUES(?,?,1)').run(result.lastInsertRowid,status);}old.close();
  const backup=backupDatabase({source:filename,directory:path.join(directory,'backups'),force:true});assert.ok(backup);
  assert.equal(backupDatabase({source:filename,directory:path.join(directory,'backups')}),null);
  const snapshot=new DatabaseSync(backup);assert.equal(snapshot.prepare('SELECT count(*) n FROM Equipment').get().n,4);snapshot.close();
  repo=createSqliteRepository(filename);const inventory=repo.inventory();assert.equal(inventory.length,4);assert.equal(inventory.find(i=>i.name==='maintenance').maintenance,1);assert.equal(inventory.find(i=>i.name==='out').missing,1);assert.equal(inventory.find(i=>i.name==='in_use').unavailable,1);assert.equal((await repo.list())[0].history.length,1);
  await repo.close();repo=null;repo=createSqliteRepository(filename);assert.equal(repo.inventory().length,4);
 }finally{await repo?.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('existing account states are preserved and CSV references are filled only once',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'it-lab-references-')),filename=path.join(directory,'inventory.db');let repo;
 try{
  const old=new DatabaseSync(filename);old.exec(fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8')
    .replace(/    Lot TEXT[^\n]*\n/,'').replace(/    ArticleNumber TEXT[^\n]*\n/,'')
    .replace(/  FirstName TEXT[^\n]*\n/,'').replace(/  AccountStatus TEXT[^\n]*\n/,'')
    .replace("  DecisionNote TEXT NOT NULL DEFAULT '', CreatedAt INTEGER NOT NULL",'  CreatedAt INTEGER NOT NULL'));
  old.prepare("INSERT INTO Equipment(Name,Category,Status,CreatedAt,UpdatedAt) VALUES(?,'Other','available',1,1)").run('Fils de prototypage Femelle-Femelle');
  old.prepare("INSERT INTO Users(Name,Email,PasswordHash,Role,Active,CreatedAt) VALUES('Manager','old@example.test','hash','manager',1,1)").run();
  old.prepare("INSERT INTO Users(Name,Email,PasswordHash,Role,Active,CreatedAt) VALUES('Inactive','inactive@example.test','hash','student',0,1)").run();old.close();
  repo=createSqliteRepository(filename);
  assert.equal(repo.users().find(u=>u.email==='old@example.test').status,'active');
  assert.equal(repo.users().find(u=>u.email==='inactive@example.test').status,'deactivated');
  const [product]=repo.inventory();assert.equal(product.lot,'1');assert.equal(product.articleNumber,'1');
  repo.editEquipment(repo.users()[0],product.id,{lot:null,articleNumber:null});
  await repo.close();repo=null;repo=createSqliteRepository(filename);
  assert.equal(repo.inventory()[0].lot,null);assert.equal(repo.inventory()[0].articleNumber,null);
 }finally{await repo?.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('migration removes per-product location while preserving stock, references and history',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'lab-location-removal-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));const filename=path.join(directory,'inventory.db');
 const db=new DatabaseSync(filename);const schema=fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8').replace('    SerialNumber TEXT', '    Location TEXT CHECK(length(Location)<=40),\n    SerialNumber TEXT');db.exec(schema);
 db.exec("INSERT INTO Equipment(Id,Name,Category,Location,Status,Lot,ArticleNumber,CreatedAt,UpdatedAt) VALUES(5,'Board','Computing','B101','available','2','8',1,1);INSERT INTO Stock(EquipmentId,Quantity) VALUES(5,9);INSERT INTO EquipmentStatusHistory(EquipmentId,Status,ChangedAt) VALUES(5,'available',1)");db.close();
 const repo=createSqliteRepository(filename);const item=repo.inventory()[0];assert.equal(item.id,5);assert.equal(item.quantity,9);assert.equal(item.lot,'2');assert.equal(item.articleNumber,'8');assert.equal(item.history.length,1);assert.equal('location' in item,false);await repo.close();
 const check=new DatabaseSync(filename);assert.equal(check.prepare('PRAGMA table_info(Equipment)').all().some(c=>c.name==='Location'),false);assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[]);check.close();
});

test('legacy global email uniqueness migrates to uniqueness for non-deleted accounts only',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'lab-reuse-email-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));const filename=path.join(directory,'inventory.db');
 const old=new DatabaseSync(filename);const schema=fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8').replace('Email TEXT NOT NULL COLLATE NOCASE','Email TEXT NOT NULL UNIQUE COLLATE NOCASE');old.exec(schema);
 old.exec("INSERT INTO Users(Id,Name,Email,PasswordHash,Role,Active,AccountStatus,DeletedAt,CreatedAt) VALUES(7,'Old student','reuse@example.test','old','student',0,'deactivated',1,1);INSERT INTO BorrowRequests(Id,StudentId,Status,Purpose,DueAt,CreatedAt,UpdatedAt) VALUES(4,7,'cancelled','Old history',9999999999999,1,1);INSERT INTO Audit(ActorId,Action,Details,At,RequestId) VALUES(7,'requested','{}',1,4)");old.close();
 let repo=createSqliteRepository(filename);const replacement=repo.registerStudent({firstName:'New',lastName:'Student',email:'REUSE@example.test'},'new');assert.notEqual(replacement.id,7);assert.equal(replacement.status,'pending');assert.equal(repo.findLogin('reuse@example.test').Id,replacement.id);assert.equal(repo.requests({role:'admin',id:0})[0].studentId,7);assert.equal(repo.requests({role:'student',id:replacement.id}).length,0);assert.throws(()=>repo.registerStudent({firstName:'Duplicate',lastName:'Student',email:'reuse@example.test'},'new'),e=>e.status===409);await repo.close();
 repo=createSqliteRepository(filename);assert.equal(repo.findLogin('reuse@example.test').Id,replacement.id);assert.equal(repo.user(7).status,'deleted');await repo.close();
 const check=new DatabaseSync(filename);assert.equal(check.prepare('SELECT count(*) N FROM Users WHERE Email=? COLLATE NOCASE').get('reuse@example.test').N,2);assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[]);check.close();
});
