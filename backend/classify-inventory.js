const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {parseCsv}=require('../database/migrations');
const {backupDatabase}=require('./lib/backup');
const ROOT=path.join(__dirname,'..');
function classifyInventory({database=process.env.SQLITE_PATH||path.join(ROOT,'data/labinventory.db'),source=path.join(ROOT,'database/inventaire_laboratoire_photos.csv'),apply=false}={}){
 if(!fs.existsSync(database))throw Error('Database not found. Start the application first.');
 const records=parseCsv(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,''));
 const assignments=new Map();
 for(const row of records.slice(1)){
  const name=row[0]?.trim(),category=row[1]?.trim();
  if(!name||!category||category==='null'||category.length>80||assignments.has(name))throw Error('Invalid or duplicate inventory classification: '+name);
  assignments.set(name,category);
 }
 if(!assignments.size)throw Error('The classification source is empty.');
 const backup=apply?backupDatabase({source:database,force:true}):null;
 const db=new DatabaseSync(path.resolve(database),{readOnly:!apply});db.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000');
 try{
  db.exec(apply?'BEGIN IMMEDIATE':'BEGIN');
  const equipment=db.prepare('SELECT Id,Name,Category FROM Equipment').all();let matched=0,updated=0;
  const unmatched=[];
  const counts=new Map();
  for(const item of equipment){
   const category=assignments.get(item.Name);
   const target=category||item.Category;
   counts.set(target,(counts.get(target)||0)+1);
   if(!category){unmatched.push({id:item.Id,name:item.Name,category:item.Category});continue;}
   matched++;
   if(apply)db.prepare('INSERT OR IGNORE INTO Categories(Name) VALUES(?)').run(category);
   if(item.Category!==category){updated++;if(apply)db.prepare('UPDATE Equipment SET Category=?,UpdatedAt=? WHERE Id=?').run(category,Date.now(),item.Id);}
  }
  const removed=db.prepare('SELECT Name FROM Categories').all().map(c=>c.Name).filter(name=>!counts.has(name));
  if(apply){
   for(const category of removed)db.prepare('DELETE FROM Categories WHERE Name=?').run(category);
   if(updated||removed.length)db.prepare("INSERT INTO Audit(ActorId,Action,Details,At) VALUES(NULL,'inventory_classified',?,?)").run(JSON.stringify({equipmentCount:updated,removedCategories:removed}),Date.now());
   if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Classification would break database references.');
  }
  db.exec('COMMIT');
  return {applied:apply,matched,updated,categories:Object.fromEntries([...counts].sort(([a],[b])=>a.localeCompare(b))),removedCategories:removed,unmatched,backup};
 }catch(error){db.exec('ROLLBACK');throw error;}finally{db.close();}
}
if(require.main===module){
 const env=path.join(ROOT,'.env');if(fs.existsSync(env))process.loadEnvFile(env);
 try{console.log(JSON.stringify(classifyInventory({apply:process.argv.includes('--apply')}),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={classifyInventory};
