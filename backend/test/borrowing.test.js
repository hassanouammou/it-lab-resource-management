const test=require('node:test');
const assert=require('node:assert/strict');
const {createSqliteRepository}=require('../../database/sqlite-repository');
function setup(t){const repo=createSqliteRepository(':memory:');t.after(()=>repo.close());const admin=repo.createAdmin('Admin','admin@example.test','not-used-in-this-test');const pending=repo.registerStudent({firstName:'Test',lastName:'Student',email:'student@example.test'},'not-used-in-this-test');const student=repo.reviewStudent(admin,pending.id,{action:'approve'});const product=repo.addEquipment(admin,{name:'Board',category:'Computing',quantity:5});return{repo,admin,student,product};}
const input=(product,quantity=2)=>({purpose:'Faculty project',dueAt:new Date(Date.now()+7*86400000).toISOString(),items:[{equipmentId:product.id,quantity}]});
test('expired collection reservations release units and cannot be handed over',t=>{
 const {repo,admin,student,product}=setup(t);let now=Date.now();t.mock.method(Date,'now',()=>now);
 const r=repo.createRequest(student,input(product));repo.actOnRequest(admin,r.id,{action:'approve'});assert.equal(repo.inventory()[0].reserved,2);
 now+=49*3600000;assert.equal(repo.inventory()[0].reserved,0);assert.equal(repo.requests(student)[0].status,'expired');
 assert.throws(()=>repo.actOnRequest(admin,r.id,{action:'handover'}),/not allowed/);
});
test('overdue loans block requests and handovers, but returns clear the restriction',t=>{
 const {repo,admin,student,product}=setup(t);let now=Date.now();t.mock.method(Date,'now',()=>now);
 const first=repo.createRequest(student,{...input(product),dueAt:new Date(now+3600000).toISOString()});
 repo.actOnRequest(admin,first.id,{action:'approve'});repo.actOnRequest(admin,first.id,{action:'handover'});
 const second=repo.createRequest(student,input(product,1));repo.actOnRequest(admin,second.id,{action:'approve'});
 now+=2*3600000;
 assert.equal(repo.allowance(student.id).blocked,true);assert.throws(()=>repo.createRequest(student,input(product,1)),/overdue/);
 assert.throws(()=>repo.actOnRequest(admin,second.id,{action:'handover'}),/overdue/);
 assert.equal(repo.dashboard().overdue,1);assert.equal(repo.dashboard().timeline.at(-1).loans,1);
 repo.returnItems(admin,first.id,{items:[{equipmentId:product.id,good:2,damaged:0,missing:0,note:'Good condition'}]});
 assert.equal(repo.allowance(student.id).blocked,false);repo.actOnRequest(admin,second.id,{action:'handover'});
});
test('multi-product returns roll back entirely when a later entry is invalid',t=>{
 const {repo,admin,student,product}=setup(t);const other=repo.addEquipment(admin,{name:'Cable',category:'Other',quantity:1});
 const r=repo.createRequest(student,{...input(product,1),items:[{equipmentId:product.id,quantity:1},{equipmentId:other.id,quantity:1}]});
 repo.actOnRequest(admin,r.id,{action:'approve'});repo.actOnRequest(admin,r.id,{action:'handover'});
 assert.throws(()=>repo.returnItems(admin,r.id,{items:[{equipmentId:product.id,good:0,damaged:1,missing:0,note:'Broken'},{equipmentId:other.id,good:2,damaged:0,missing:0,note:''}]}),/exceed/);
 assert.equal(repo.requests(student)[0].returns.length,0);assert.equal(repo.inventory().find(i=>i.id===product.id).maintenance,0);
});
