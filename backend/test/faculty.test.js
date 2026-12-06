const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createApp}=require('../server');
const {createSqliteRepository}=require('../../database/sqlite-repository');
const {hashPassword}=require('../lib/security');
async function fixture(t){
 const repo=createSqliteRepository(':memory:');const hash=await hashPassword('short');const admin=repo.createAdmin('Admin','admin@example.test',hash);
 const manager=repo.createManager(admin,{firstName:'Lab',lastName:'Manager',email:'manager@example.test'},hash);
 const pending=repo.registerStudent({firstName:'Test',lastName:'Student',email:'student@example.test'},hash);const student=repo.reviewStudent(manager,pending.id,{action:'approve'});
 const server=createApp({repository:repo}).listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(resolve=>server.close(resolve));await repo.close();});
 const call=async(route,method='GET',body,session={})=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/api${route}`,{method,headers:{'Content-Type':'application/json',Cookie:session.cookie||'','X-CSRF-Token':session.csrf||''},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json(),response};};
 const sessions={};for(const user of [admin,manager,student]){const r=await call('/login','POST',{email:user.email,password:'short'});sessions[user.role]={csrf:r.data.csrf,cookie:r.response.headers.get('set-cookie').split(';')[0]};}
 return {repo,admin,manager,student,call,sessions};
}
test('staff manage categories; duplicates and student writes are rejected; renaming preserves equipment and stock',async t=>{
 const {call,sessions:s}=await fixture(t);
 assert.equal((await call('/categories','POST',{name:'Custom sensors'},s.student)).status,403);
 assert.equal((await call('/categories','POST',{name:'Custom sensors'},s.manager)).status,201);
 assert.equal((await call('/categories','POST',{name:'CUSTOM SENSORS'},s.admin)).status,409);
 const item=await call('/equipment','POST',{name:'Sensor',category:'Custom sensors',quantity:8,lot:'1',articleNumber:'1'},s.manager);assert.equal(item.status,201);assert.equal(item.data.quantityVerified,true);
 assert.equal((await call('/categories','PATCH',{previous:'CUSTOM SENSORS',name:'Laboratory sensors'},s.manager)).status,200);
 const items=await call('/equipment','GET',undefined,s.student);assert.equal(items.data[0].category,'Laboratory sensors');assert.equal(items.data[0].quantity,8);
 assert.equal((await call('/equipment','POST',{name:'Bad',category:'Unknown',quantity:1},s.manager)).status,400);
 // Paper references are advisory: a second product can share the source grouping, but not the internal ID.
 const second=await call('/equipment','POST',{name:'Other sensor',category:'Laboratory sensors',quantity:2,lot:'1',articleNumber:'1'},s.manager);assert.equal(second.status,201);assert.notEqual(second.data.id,item.data.id);
 assert.equal((await call('/equipment/'+item.data.id+'/details','PATCH',{lot:'2',articleNumber:''},s.manager)).data.articleNumber,null);
});
test('teaching loans require staff/session details, remain pending until approval and share stock and condition returns',async t=>{
 const {call,sessions:s}=await fixture(t);const item=(await call('/equipment','POST',{name:'Arduino',category:'Computing',quantity:12},s.manager)).data;
 const body={purpose:'Electronics practical',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:8}],teaching:{teacher:'Faculty Teacher',module:'Embedded systems',programme:'IISE',academicYear:'2026 / 2027'}};
 assert.equal((await call('/requests','POST',{...body,teaching:{}},s.manager)).status,400);
 assert.equal((await call('/requests','POST',{...body,teaching:{...body.teaching,collectionAt:body.dueAt}},s.manager)).status,400);
 // Student-supplied kind cannot bypass their unit cap.
 assert.equal((await call('/requests','POST',{...body,kind:'teaching'},s.student)).status,409);
 const created=await call('/requests','POST',body,s.manager);assert.equal(created.status,201);const loan=created.data;
 assert.equal(loan.kind,'teaching');assert.equal(loan.studentName,'Faculty Teacher');assert.equal(loan.teaching.module,'Embedded systems');assert.equal(loan.status,'pending');
 assert.equal((await call('/equipment','GET',undefined,s.manager)).data[0].available,12);
 assert.equal((await call('/requests','GET',undefined,s.student)).data.length,0);
 const act=action=>call('/requests/'+loan.id+'/action','POST',{action},s.manager);
 assert.equal((await act('approve')).data.status,'approved');assert.equal((await call('/equipment','GET',undefined,s.manager)).data[0].available,4);
 assert.equal((await act('handover')).data.status,'borrowed');
 const returned=await call('/requests/'+loan.id+'/returns','POST',{items:[{equipmentId:item.id,good:6,damaged:1,missing:1,note:'One broken, one lost'}]},s.manager);
 assert.equal(returned.data.status,'completed');const stock=(await call('/equipment','GET',undefined,s.manager)).data[0];assert.equal(stock.available,10);assert.equal(stock.maintenance,1);assert.equal(stock.missing,1);
});
test('legacy category constraint migration preserves IDs, references, quantities and renamed categories on restart',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'faculty-migration-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));const filename=path.join(folder,'test.db');
 const legacy=new DatabaseSync(filename);let schema=fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8').replace('Category TEXT NOT NULL,',"Category TEXT NOT NULL CHECK (Category IN ('Measurement','Computing','Optics','Chemistry','Safety','Other')),");legacy.exec(schema);
 legacy.prepare("INSERT INTO Equipment(Id,Name,Category,Status,CreatedAt,UpdatedAt) VALUES(42,'Legacy sensor','Computing','available',1,1)").run();legacy.exec("INSERT INTO Stock(EquipmentId,Quantity) VALUES(42,7);INSERT INTO EquipmentStatusHistory(EquipmentId,Status,ChangedAt) VALUES(42,'available',1)");legacy.close();
 let repo=createSqliteRepository(filename);const admin=repo.createAdmin('Admin','admin@example.test','unused');assert.equal(repo.inventory(admin)[0].quantityVerified,false);repo.deleteCategory(admin,{name:'Optics'});repo.saveCategory(admin,{name:'Faculty electronics'},'Computing');repo.editEquipment(admin,42,{category:'Faculty electronics',lot:'1',articleNumber:'21'});await repo.close();
 repo=createSqliteRepository(filename);const item=repo.inventory(admin)[0];assert.equal(item.id,42);assert.equal(item.quantity,7);assert.equal(item.category,'Faculty electronics');assert.equal(item.history.length,1);assert.equal(repo.categories().some(c=>c.name==='Computing'),false);assert.equal(repo.categories().some(c=>c.name==='Optics'),false);
 repo.adjustStock(admin,42,{quantity:7,maintenance:0,missing:0,unavailable:0,note:'Physical count confirmed'});assert.equal(repo.inventory(admin)[0].quantityVerified,true);await repo.close();
 const check=new DatabaseSync(filename);assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[]);check.close();
});

test('category deletion enforces staff permissions and safely reassigns active and archived equipment without changing loans',async t=>{
 const {call,sessions:s,repo,admin}=await fixture(t);
 assert.equal((await call('/categories','DELETE',{name:'Optics'},s.student)).status,403);
 assert.equal((await call('/categories','DELETE',{name:'Optics'})).status,401);
 assert.equal((await call('/categories','DELETE',{name:'Optics'},s.manager)).status,200);
 assert.equal((await call('/categories','DELETE',{name:'Optics'},s.admin)).status,404);
 const item=(await call('/equipment','POST',{name:'Board',category:'Computing',quantity:5},s.manager)).data;
 const archived=(await call('/equipment','POST',{name:'Archived board',category:'Computing',quantity:1},s.manager)).data;
 await call('/equipment/'+archived.id,'DELETE',{},s.manager);
 const usage=(await call('/categories','GET',undefined,s.manager)).data.find(c=>c.name==='Computing');assert.equal(usage.equipmentCount,2);assert.equal(usage.archivedCount,1);
 assert.equal((await call('/categories','GET',undefined,s.student)).data.find(c=>c.name==='Computing').equipmentCount,undefined);
 const loan=(await call('/requests','POST',{purpose:'Project',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:2}]},s.student)).data;
 await call('/requests/'+loan.id+'/action','POST',{action:'approve'},s.manager);
 assert.equal((await call('/categories','DELETE',{name:'Computing'},s.admin)).status,409);
 assert.equal((await call('/categories','DELETE',{name:'Computing',replacement:'COMPUTING'},s.manager)).status,400);
 assert.equal((await call('/categories','DELETE',{name:'Computing',replacement:'Nonexistent'},s.manager)).status,404);
 assert.equal((await call('/equipment','GET',undefined,s.manager)).data[0].category,'Computing');
 const result=await call('/categories','DELETE',{name:'COMPUTING',replacement:'Sensors'},s.manager);assert.equal(result.status,200);assert.equal(result.data.equipmentCount,2);
 assert.equal((await call('/categories','GET',undefined,s.student)).data.some(c=>c.name==='Computing'),false);
 const updated=(await call('/equipment','GET',undefined,s.manager)).data[0];assert.equal(updated.id,item.id);assert.equal(updated.category,'Sensors');assert.equal(updated.quantity,5);assert.equal(updated.reserved,2);assert.equal(updated.available,3);
 const requests=(await call('/requests','GET',undefined,s.student)).data;assert.equal(requests[0].id,loan.id);assert.equal(requests[0].status,'approved');assert.equal(requests[0].items[0].equipmentId,item.id);
 const audit=repo.auditLog(admin).find(entry=>entry.action==='category_deleted'&&entry.details.name==='Computing');assert.equal(audit.details.replacement,'Sensors');assert.equal(audit.details.equipmentCount,2);
});
