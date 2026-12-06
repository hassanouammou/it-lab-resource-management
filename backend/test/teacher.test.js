const test=require('node:test');const assert=require('node:assert/strict');const {once}=require('node:events');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {DatabaseSync}=require('node:sqlite');
const {createApp}=require('../server');const {createSqliteRepository}=require('../../database/sqlite-repository');const {hashPassword}=require('../lib/security');
async function fixture(t){
 const repo=createSqliteRepository(':memory:');const hash=await hashPassword('short');const admin=repo.createAdmin('Admin','admin@example.test',hash);const manager=repo.createManager(admin,{firstName:'Lab',lastName:'Manager',email:'manager@example.test'},hash);
 const pending=repo.registerStudent({firstName:'Test',lastName:'Student',email:'student@example.test'},hash);const student=repo.reviewStudent(manager,pending.id,{action:'approve'});
 const server=createApp({repository:repo}).listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>server.close(r));await repo.close();});
 const call=async(route,method='GET',body,session={})=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/api${route}`,{method,headers:{'Content-Type':'application/json',Cookie:session.cookie||'','X-CSRF-Token':session.csrf||''},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json();return {status:response.status,data,response};};
 const login=async email=>{const r=await call('/login','POST',{email,password:'short'});return {csrf:r.data.csrf,cookie:r.response.headers.get('set-cookie').split(';')[0]};};
 const sessions={admin:await login(admin.email),manager:await login(manager.email),student:await login(student.email)};
 const register=async(name='Teacher')=>{const r=await call('/register','POST',{firstName:name,lastName:'Test',email:name.toLowerCase()+'@example.test',password:'short',role:'teacher'});return {user:r.data.user,session:{csrf:r.data.csrf,cookie:r.response.headers.get('set-cookie').split(';')[0]}};};
 return {repo,call,sessions,register,manager};
}
test('teacher registration needs approval of a borrower role; pending access and privilege escalation are blocked',async t=>{
 const {call,sessions:s,register}=await fixture(t);const teacher=await register();assert.equal(teacher.user.role,'teacher');assert.equal(teacher.user.active,false);
 assert.equal((await call('/requests','GET',undefined,teacher.session)).status,403);
 assert.ok((await call('/users','GET',undefined,s.manager)).data.some(u=>u.id===teacher.user.id&&u.role==='teacher'));
 assert.equal((await call('/users/'+teacher.user.id+'/review','POST',{action:'approve',role:'teacher'},s.student)).status,403);
 assert.equal((await call('/users/'+teacher.user.id+'/review','POST',{action:'approve',role:'admin'},s.manager)).status,400);
 assert.equal((await call('/users/'+teacher.user.id+'/review','POST',{action:'approve',role:'teacher'},s.manager)).data.role,'teacher');
 assert.equal((await call('/session','GET',undefined,teacher.session)).data.user.active,true);
 for(const route of ['/users','/audit','/dashboard'])assert.equal((await call(route,'GET',undefined,teacher.session)).status,403);
 for(const [route,method,body] of [['/categories','POST',{name:'Unauthorized'}],['/equipment','POST',{}],['/settings','PATCH',{}],['/users/managers','POST',{password:'short'}]])assert.equal((await call(route,method,body,teacher.session)).status,403);
 const corrected=await register('Corrected');const result=await call('/users/'+corrected.user.id+'/review','POST',{action:'approve',role:'student'},s.manager);assert.equal(result.data.role,'student');assert.equal((await call('/session','GET',undefined,corrected.session)).data.user.role,'student');
 const refused=await register('Refused');assert.equal((await call('/users/'+refused.user.id+'/review','POST',{action:'reject',note:'Identity not confirmed'},s.manager)).data.status,'rejected');assert.equal((await call('/equipment','GET',undefined,refused.session)).status,403);
});
test('teachers request only for themselves, cannot access other loans or approve handovers, and stock waits for manager approval',async t=>{
 const {repo,call,sessions:s,register,manager}=await fixture(t);const teacher=await register(),other=await register('Other');for(const u of [teacher,other])repo.reviewStudent(manager,u.user.id,{action:'approve'});
 const item=(await call('/equipment','POST',{name:'Arduino',category:'Computing',quantity:20},s.manager)).data;
 const body={purpose:'Class practical',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:8}],teaching:{teacher:'Forged identity',module:'Embedded systems',programme:'IISE',level:'Master',collectionAt:new Date(Date.now()+3600000).toISOString()}};
 assert.equal((await call('/requests','POST',{...body,teaching:{module:'Incomplete'}},teacher.session)).status,400);
 const loan=(await call('/requests','POST',body,teacher.session)).data;assert.equal(loan.kind,'teaching');assert.equal(loan.teaching.teacher,teacher.user.name);assert.equal(loan.status,'pending');assert.equal((await call('/allowance','GET',undefined,teacher.session)).data.limit,null);
 assert.equal((await call('/equipment','GET',undefined,teacher.session)).data[0].available,20);
 assert.deepEqual((await call('/requests','GET',undefined,other.session)).data,[]);assert.deepEqual((await call('/requests','GET',undefined,s.student)).data,[]);
 for(const action of ['approve','reject','handover','cancel'])assert.equal((await call('/requests/'+loan.id+'/action','POST',{action},other.session)).status,403);
 assert.equal((await call('/requests/'+loan.id+'/action','POST',{action:'approve'},teacher.session)).status,403);
 assert.equal((await call('/requests/'+loan.id+'/action','POST',{action:'approve'},s.manager)).data.status,'approved');
 assert.equal((await call('/equipment','GET',undefined,teacher.session)).data[0].available,12);
 assert.equal((await call('/requests/'+loan.id+'/action','POST',{action:'handover'},s.manager)).data.status,'borrowed');
 assert.equal((await call('/requests/'+loan.id+'/returns','POST',{},teacher.session)).status,403);
 assert.equal((await call('/requests/'+loan.id+'/returns','POST',{items:[{equipmentId:item.id,good:8,damaged:0,missing:0,note:''}]},s.manager)).data.status,'completed');
 const visible=(await call('/requests','GET',undefined,teacher.session)).data[0];assert.deepEqual(visible.history,[]);assert.equal(visible.returns[0].actor,undefined);
 const own=(await call('/requests','POST',body,teacher.session)).data;assert.equal((await call('/requests/'+own.id+'/action','POST',{action:'cancel'},teacher.session)).data.status,'cancelled');
 assert.ok(repo.auditLog(manager).some(e=>e.actorRole==='teacher'));assert.equal((await call('/users/'+teacher.user.id,'PATCH',{active:false},s.manager)).status,200);assert.equal((await call('/equipment','GET',undefined,teacher.session)).status,401);
});
test('student study context is validated and saved for practical work, projects and PFE',async t=>{
 const {call,sessions:s}=await fixture(t);const item=(await call('/equipment','POST',{name:'Sensor',category:'Computing',quantity:3},s.manager)).data;
 const body={purpose:'Faculty assignment',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:1}]};
 for(const type of ['practical','project','pfe']){const result=await call('/requests','POST',{...body,study:{type,module:'IoT'}},s.student);assert.equal(result.status,201);assert.deepEqual(result.data.study,{type,module:'IoT'});assert.equal(result.data.kind,'student');}
 assert.equal((await call('/requests','POST',{...body,study:{type:'other',module:'IoT'}},s.student)).status,400);assert.equal((await call('/requests','POST',{...body,study:{type:'pfe'}},s.student)).status,400);
});
test('three-role database migration keeps account IDs, sessions, loans and audit references',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'teacher-migration-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));const database=path.join(folder,'test.db');const db=new DatabaseSync(database);
 const schema=fs.readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8').replace("Role IN ('admin','manager','student','teacher')","Role IN ('admin','manager','student')");db.exec(schema);
 db.exec("INSERT INTO Users(Id,Name,Email,PasswordHash,Role,CreatedAt) VALUES(7,'Existing student','existing@example.test','unchanged','student',1);INSERT INTO Sessions VALUES('existing-session',7,'csrf',9999999999999);INSERT INTO BorrowRequests(Id,StudentId,Purpose,DueAt,CreatedAt,UpdatedAt) VALUES(9,7,'Legacy loan',9999999999999,1,1);INSERT INTO Audit(ActorId,Action,Details,At,RequestId) VALUES(7,'requested','{}',1,9)");db.close();
 const repo=createSqliteRepository(database);assert.equal(repo.user(7).name,'Existing student');assert.equal(repo.requests({role:'student',id:7})[0].id,9);const pending=repo.registerStudent({firstName:'New',lastName:'Teacher',email:'new@example.test',role:'teacher'},'unused');assert.equal(pending.role,'teacher');await repo.close();
 const check=new DatabaseSync(database);assert.equal(check.prepare('SELECT UserId FROM Sessions').get().UserId,7);assert.equal(check.prepare('SELECT ActorId FROM Audit WHERE RequestId=9').get().ActorId,7);assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[]);check.close();
});

test('account deletion enforces roles, protects admin/self and prevents reactivation of deleted accounts',async t=>{
 const {repo,call,sessions:s,register,manager}=await fixture(t);const teacher=await register();repo.reviewStudent(manager,teacher.user.id,{action:'approve'});
 const admin=(await call('/session','GET',undefined,s.admin)).data.user;
 assert.equal((await call('/users/'+admin.id,'DELETE',{},s.admin)).status,403);
 assert.equal((await call('/users/'+manager.id,'DELETE',{},s.manager)).status,403);
 assert.equal((await call('/users/'+admin.id,'DELETE',{},s.manager)).status,403);
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.student)).status,403);
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},teacher.session)).status,403);
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.manager)).status,200);
 assert.equal((await call('/session','GET',undefined,teacher.session)).data.user,null);
 assert.equal((await call('/login','POST',{email:teacher.user.email,password:'short'})).status,401);
 assert.equal((await call('/users/'+teacher.user.id,'PATCH',{active:true},s.manager)).status,404);
 assert.equal((await call('/users/'+teacher.user.id+'/review','POST',{action:'approve'},s.manager)).status,404);
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.admin)).status,404);
 const peer=(await call('/users/managers','POST',{firstName:'Peer',lastName:'Manager',email:'peer@example.test',password:'short'},s.admin)).data;
 assert.equal((await call('/users/'+peer.id,'DELETE',{},s.manager)).status,403);
 assert.equal((await call('/users/'+peer.id,'DELETE',{},s.admin)).status,200);
 assert.equal((await call('/users','GET',undefined,s.admin)).data.some(u=>u.id===peer.id),false);
});
test('deleting a student cancels pending requests and reservations atomically and retains their history',async t=>{
 const {repo,call,sessions:s,manager}=await fixture(t);const student=(await call('/session','GET',undefined,s.student)).data.user;
 const item=(await call('/equipment','POST',{name:'Sensor',category:'Computing',quantity:10},s.manager)).data;
 const body={purpose:'Project',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:2}]};
 const pending=(await call('/requests','POST',body,s.student)).data;const reserved=(await call('/requests','POST',body,s.student)).data;
 await call('/requests/'+reserved.id+'/action','POST',{action:'approve'},s.manager);assert.equal(repo.inventory(manager)[0].reserved,2);
 assert.equal((await call('/users/'+student.id,'DELETE',{},s.manager)).status,200);assert.equal(repo.inventory(manager)[0].reserved,0);assert.equal(repo.inventory(manager)[0].available,10);
 assert.equal((await call('/equipment','GET',undefined,s.student)).status,401);assert.equal((await call('/users','GET',undefined,s.manager)).data.some(u=>u.id===student.id),false);
 const records=(await call('/requests','GET',undefined,s.manager)).data;assert.equal(records.length,2);for(const r of records){assert.ok([pending.id,reserved.id].includes(r.id));assert.equal(r.status,'cancelled');assert.equal(r.studentName,student.name);}
 const audit=(await call('/audit','GET',undefined,s.admin)).data.find(entry=>entry.action==='account_deleted');assert.equal(audit.context.account.name,student.name);
});
test('deletion is blocked until outstanding loans are fully accounted for; teacher history survives deletion',async t=>{
 const {repo,call,sessions:s,register,manager}=await fixture(t);const teacher=await register();repo.reviewStudent(manager,teacher.user.id,{action:'approve'});
 const item=(await call('/equipment','POST',{name:'Board',category:'Computing',quantity:4},s.manager)).data;
 const body={purpose:'Class',dueAt:new Date(Date.now()+86400000).toISOString(),teaching:{module:'IoT',programme:'IISE',level:'Master',collectionAt:new Date(Date.now()+3600000).toISOString()},items:[{equipmentId:item.id,quantity:2}]};
 const loan=(await call('/requests','POST',body,teacher.session)).data;for(const action of ['approve','handover'])await call('/requests/'+loan.id+'/action','POST',{action},s.manager);
 assert.equal((await call('/users','GET',undefined,s.manager)).data.find(u=>u.id===teacher.user.id).borrowedUnits,2);
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.manager)).status,409);assert.equal((await call('/session','GET',undefined,teacher.session)).data.user.active,true);
 const giveBack=()=>call('/requests/'+loan.id+'/returns','POST',{items:[{equipmentId:item.id,good:1,damaged:0,missing:0,note:''}]},s.manager);
 await giveBack();assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.admin)).status,409);await giveBack();
 assert.equal((await call('/users/'+teacher.user.id,'DELETE',{},s.manager)).status,200);
 const history=(await call('/requests','GET',undefined,s.admin)).data.find(r=>r.id===loan.id);assert.equal(history.status,'completed');assert.equal(history.studentName,teacher.user.name);assert.equal(history.returns.length,2);assert.equal(history.items[0].good,2);assert.equal(repo.inventory(manager)[0].available,4);
});

test('every role can update only their own first/last names; pending and rejected users remain restricted',async t=>{
 const {repo,call,sessions:s,register,manager}=await fixture(t);const teacher=await register();repo.reviewStudent(manager,teacher.user.id,{action:'approve'});
 for(const [role,session] of [...Object.entries(s),['teacher',teacher.session]]){
  const previous=(await call('/session','GET',undefined,session)).data.user;
  const result=await call('/profile','PATCH',{firstName:' Updated ',lastName:role},session);assert.equal(result.status,200);assert.equal(result.data.name,'Updated '+role);assert.equal(result.data.firstName,'Updated');assert.equal(result.data.role,role);assert.equal(result.data.email,previous.email);assert.equal('passwordHash' in result.data,false);
  assert.equal((await call('/profile','PATCH',{firstName:'No',lastName:'Promotion',role:'admin'},session)).status,400);
  assert.equal((await call('/profile','PATCH',{firstName:'',lastName:'Empty'},session)).status,400);
  assert.equal((await call('/profile','PATCH',{firstName:'No',lastName:'Email',email:'other@example.test'},session)).status,400);
 }
 assert.equal((await call('/profile','PATCH',{firstName:'No',lastName:'Session'})).status,401);
 assert.equal((await call('/profile','PATCH',{firstName:'No',lastName:'CSRF'},{cookie:s.student.cookie})).status,403);
 const pending=await register('Pending');assert.equal((await call('/profile','PATCH',{firstName:'Pending',lastName:'Updated'},pending.session)).data.active,false);assert.equal((await call('/equipment','GET',undefined,pending.session)).status,403);
 repo.reviewStudent(manager,pending.user.id,{action:'reject',note:'Review needed'});assert.equal((await call('/profile','PATCH',{firstName:'Rejected',lastName:'Updated'},pending.session)).data.status,'rejected');
});
test('password changes require the current password, preserve the current session and revoke others without logging secrets',async t=>{
 const {repo,call,sessions:s}=await fixture(t);const initial=(await call('/session','GET',undefined,s.student)).data.user;
 const otherLogin=await call('/login','POST',{email:initial.email,password:'short'});const other={csrf:otherLogin.data.csrf,cookie:otherLogin.response.headers.get('set-cookie').split(';')[0]};
 const change=body=>call('/profile/password','PATCH',body,s.student);
 assert.equal((await change({currentPassword:'wrong',newPassword:'x',confirmation:'x'})).status,400);assert.ok((await call('/session','GET',undefined,s.student)).data.user);
 assert.equal((await change({currentPassword:'short',newPassword:'x',confirmation:'different'})).status,400);
 assert.equal((await change({currentPassword:'short',newPassword:'',confirmation:''})).status,400);
 assert.equal((await change({currentPassword:'short',newPassword:'x'.repeat(129),confirmation:'x'.repeat(129)})).status,400);
 assert.equal((await change({currentPassword:'short',newPassword:'x',confirmation:'x',userId:1})).status,400);
 const result=await change({currentPassword:'short',newPassword:'x',confirmation:'x'});assert.equal(result.status,200);assert.equal(result.data.ok,true);
 assert.equal((await call('/session','GET',undefined,s.student)).data.user.id,initial.id);assert.equal((await call('/equipment','GET',undefined,other)).status,401);
 assert.equal((await call('/login','POST',{email:initial.email,password:'short'})).status,401);assert.equal((await call('/login','POST',{email:initial.email,password:'x'})).status,200);
 const event=repo.auditLog({role:'admin'}).find(entry=>entry.action==='password_changed');assert.deepEqual(event.details,{userId:initial.id});assert.equal(event.context.account.name,initial.name);
});

test('email reuse after deletion creates a separate account without restoring old sessions, loans or privileges',async t=>{
 const {repo,call,sessions:s,manager}=await fixture(t);const old=(await call('/session','GET',undefined,s.student)).data.user;
 const item=(await call('/equipment','POST',{name:'Board',category:'Computing',quantity:3},s.manager)).data;
 const loan=(await call('/requests','POST',{purpose:'Old request',dueAt:new Date(Date.now()+86400000).toISOString(),items:[{equipmentId:item.id,quantity:1}]},s.student)).data;
 assert.equal((await call('/users/'+old.id,'DELETE',{},s.manager)).status,200);
 const body={firstName:'New',lastName:'Teacher',email:old.email.toUpperCase(),password:'new',role:'teacher'};
 const replacement=await call('/register','POST',body);assert.equal(replacement.status,200);assert.notEqual(replacement.data.user.id,old.id);assert.equal(replacement.data.user.status,'pending');assert.equal(replacement.data.user.role,'teacher');
 const fresh={csrf:replacement.data.csrf,cookie:replacement.response.headers.get('set-cookie').split(';')[0]};
 assert.equal((await call('/register','POST',body)).status,409);assert.equal((await call('/login','POST',{email:old.email,password:'short'})).status,401);
 repo.reviewStudent(manager,replacement.data.user.id,{action:'approve'});assert.deepEqual((await call('/requests','GET',undefined,fresh)).data,[]);assert.equal((await call('/equipment','GET',undefined,s.student)).status,401);
 const history=(await call('/requests','GET',undefined,s.admin)).data.find(r=>r.id===loan.id);assert.equal(history.studentId,old.id);assert.equal(history.studentName,old.name);assert.equal(history.studentEmail,old.email);assert.equal(history.status,'cancelled');
 const peer=(await call('/users/managers','POST',{firstName:'Original',lastName:'Manager',email:'reuse@example.test',password:'short'},s.admin)).data;
 await call('/users/'+peer.id,'DELETE',{},s.admin);const newManager=await call('/users/managers','POST',{firstName:'Replacement',lastName:'Manager',email:'REUSE@example.test',password:'new'},s.admin);assert.equal(newManager.status,201);assert.notEqual(newManager.data.id,peer.id);
});
