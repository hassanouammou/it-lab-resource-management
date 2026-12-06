const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createSqliteRepository}=require('../../database/sqlite-repository');
const {classifyInventory}=require('../classify-inventory');
test('explicit classification uses source categories, preserves all stock and references, keeps unidentified products and persists cleanup',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'inventory-classification-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));const database=path.join(folder,'inventory.db');
 let repo=createSqliteRepository(database);const admin=repo.createAdmin('Admin','admin@example.test','unused');
 const cable=repo.addEquipment(admin,{name:'Fils de prototypage Femelle-Femelle',category:'Other',quantity:6,lot:'1',articleNumber:'1',notes:'Keep these notes'});
 const sensor=repo.addEquipment(admin,{name:'Circuit LM35',category:'Other',quantity:2});repo.archiveEquipment(admin,sensor.id);
 repo.addEquipment(admin,{name:'Unidentified device',category:'Measurement',quantity:1});await repo.close();
 const snapshot=()=>{const db=new DatabaseSync(database,{readOnly:true});try{return {equipment:db.prepare('SELECT * FROM Equipment ORDER BY Id').all().map(({Category,UpdatedAt,...row})=>row),stock:db.prepare('SELECT * FROM Stock ORDER BY EquipmentId').all(),history:db.prepare('SELECT * FROM EquipmentStatusHistory ORDER BY Id').all()};}finally{db.close();}};
 const original=snapshot();const preview=classifyInventory({database});assert.equal(preview.applied,false);assert.equal(preview.matched,2);assert.equal(preview.updated,2);assert.deepEqual(snapshot(),original);
 const result=classifyInventory({database,apply:true});assert.equal(result.updated,2);assert.equal(result.unmatched.length,1);assert.ok(fs.existsSync(result.backup));assert.deepEqual(snapshot(),original);
 repo=createSqliteRepository(database);assert.equal(repo.inventory(admin).find(e=>e.id===cable.id).category,'Cables');assert.equal(repo.categories().some(c=>c.name==='Chemistry'),false);assert.equal(repo.categories().some(c=>c.name==='Other'),false);assert.equal(repo.categories().some(c=>c.name==='Sensors'),true);await repo.close();
 const second=classifyInventory({database,apply:true});assert.equal(second.updated,0);assert.deepEqual(second.removedCategories,[]);assert.deepEqual(snapshot(),original);
 const db=new DatabaseSync(database,{readOnly:true});assert.equal(db.prepare('SELECT Category FROM Equipment WHERE Id=?').get(sensor.id).Category,'Sensors');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(db.prepare("SELECT count(*) N FROM Audit WHERE Action='inventory_classified'").get().N,1);db.close();
});
