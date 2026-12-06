const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const ROOT=path.join(__dirname,'..','..');
function backupDatabase({source=process.env.SQLITE_PATH||path.join(ROOT,'data','labinventory.db'),directory=process.env.BACKUP_DIR||path.join(path.dirname(path.resolve(source)),'backups'),force=false}={}){
 if(source===':memory:'||!fs.existsSync(source))return null;
 const folder=path.resolve(directory);fs.mkdirSync(folder,{recursive:true});
 const backups=fs.readdirSync(folder).filter(name=>/^inventory-[0-9T-]+\.db$/.test(name)).sort();
 if(!force&&backups.length&&Date.now()-fs.statSync(path.join(folder,backups.at(-1))).mtimeMs<24*3600000)return null;
 const target=path.join(folder,'inventory-'+new Date().toISOString().replace(/[:.]/g,'-').replace('Z','')+'.db');
 const db=new DatabaseSync(path.resolve(source),{readOnly:true});
 try{db.prepare('VACUUM INTO ?').run(target);}finally{db.close();}
 fs.chmodSync(target,0o600);return target;
}
module.exports={backupDatabase};
if(require.main===module){const env=path.join(ROOT,'.env');if(fs.existsSync(env))process.loadEnvFile(env);try{const result=backupDatabase({force:true});console.log(result?'Database backup created: '+result:'No file-based database to back up.');}catch(error){console.error(error.message);process.exitCode=1;}}
