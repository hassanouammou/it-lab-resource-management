const fs=require('node:fs');
const path=require('node:path');
function parseCsv(source){
 const rows=[];let row=[],value='',quoted=false;
 for(let i=0;i<source.length;i++){
  const c=source[i];
  if(c==='"'){if(quoted&&source[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
  else if(c===','&&!quoted){row.push(value);value='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&source[i+1]==='\n')i++;row.push(value);if(row.some(v=>v.length))rows.push(row);row=[];value='';}
  else value+=c;
 }
 if(value||row.length){row.push(value);rows.push(row);}return rows;
}
module.exports=function migrate(db){
 db.exec('PRAGMA foreign_keys=OFF');
 db.exec('BEGIN IMMEDIATE');
 try{
  const columns=table=>new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name));
  const users=columns('Users');
  if(!users.has('DeletedAt'))db.exec('ALTER TABLE Users ADD COLUMN DeletedAt INTEGER');
  for(const column of ['FirstName','LastName','DecisionNote'])if(!users.has(column))db.exec(`ALTER TABLE Users ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  if(!users.has('AccountStatus')){
   db.exec("ALTER TABLE Users ADD COLUMN AccountStatus TEXT NOT NULL DEFAULT 'active' CHECK(AccountStatus IN ('pending','active','rejected','deactivated'))");
   db.exec("UPDATE Users SET AccountStatus=CASE WHEN Active=1 THEN 'active' ELSE 'deactivated' END");
  }
  db.exec("UPDATE Users SET AccountStatus='deactivated' WHERE Active=0 AND AccountStatus='active'");
  const userDefinition=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='Users'").get().sql;
  if(!userDefinition.includes("'teacher'")||/Email\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(userDefinition)){
   const replacement=userDefinition.replace(/CREATE TABLE(?: IF NOT EXISTS)? ["`]?Users["`]?/i,'CREATE TABLE Users_accounts_migration').replace(/(Email\s+TEXT\s+NOT\s+NULL)\s+UNIQUE/i,'$1').replace(/Role\s+IN\s*\([^)]*\)/i,"Role IN ('admin','manager','student','teacher')");
   db.exec(replacement);
   const names=[...columns('Users')].map(name=>'"'+name+'"').join(',');
   db.exec(`INSERT INTO Users_accounts_migration (${names}) SELECT ${names} FROM Users; DROP TABLE Users; ALTER TABLE Users_accounts_migration RENAME TO Users`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_LiveEmail ON Users(Email COLLATE NOCASE) WHERE DeletedAt IS NULL');
  const equipment=columns('Equipment');
  if(equipment.has('Location'))db.exec('ALTER TABLE Equipment DROP COLUMN Location');
  for(const column of ['Lot','ArticleNumber'])if(!equipment.has(column))db.exec(`ALTER TABLE Equipment ADD COLUMN ${column} TEXT CHECK(length(${column})<=40)`);
  db.exec('CREATE TABLE IF NOT EXISTS Migrations (Name TEXT PRIMARY KEY,AppliedAt INTEGER NOT NULL)');
  const name='csv-equipment-references-v1';
  if(!db.prepare('SELECT Name FROM Migrations WHERE Name=?').get(name)){
   const filename=path.join(__dirname,'inventaire_laboratoire_photos.csv');
   if(fs.existsSync(filename)){
    const records=parseCsv(fs.readFileSync(filename,'utf8').replace(/^\uFEFF/,''));
    const lotColumn=records[0].indexOf('Lot (source)'),articleColumn=records[0].findIndex(header=>/article.*\(source\)/i.test(header));
    for(const record of records.slice(1)){
     const optional=value=>!value||value.trim().toLowerCase()==='null'?null:value.trim();
     const lot=optional(record[lotColumn]),article=optional(record[articleColumn]);
     if((lot?.length||0)>40||(article?.length||0)>40)continue;
     db.prepare('UPDATE Equipment SET Lot=?,ArticleNumber=? WHERE Name=? AND Lot IS NULL AND ArticleNumber IS NULL').run(lot,article,record[0].trim());
    }
   }
   db.prepare('INSERT INTO Migrations VALUES(?,?)').run(name,Date.now());
  }
  // Rebuild only the legacy category-constrained table, preserving every ID and reference.
  const definition=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='Equipment'").get().sql;
  if(/CHECK\s*\(\s*Category\s+IN/i.test(definition)){
   const replacement=definition.replace(/CREATE TABLE(?: IF NOT EXISTS)? ["`]?Equipment["`]?/i,'CREATE TABLE Equipment_categories_migration').replace(/CHECK\s*\(\s*Category\s+IN\s*\([^)]*\)\s*\)/i,'');
   db.exec(replacement);
   const names=[...columns('Equipment')].map(name=>'"'+name+'"').join(',');
   db.exec(`INSERT INTO Equipment_categories_migration (${names}) SELECT ${names} FROM Equipment; DROP TABLE Equipment; ALTER TABLE Equipment_categories_migration RENAME TO Equipment`);
  }
  db.exec("CREATE TABLE IF NOT EXISTS Categories (Name TEXT PRIMARY KEY COLLATE NOCASE CHECK(length(trim(Name)) BETWEEN 1 AND 80))");
  db.exec('INSERT OR IGNORE INTO Categories SELECT DISTINCT Category FROM Equipment');
  if(!db.prepare('SELECT Name FROM Migrations WHERE Name=?').get('editable-categories-v1')){
   for(const category of ['Measurement','Computing','Optics','Chemistry','Safety','Other','Sensors','Boards and microcontrollers','Communication','Electronic components','Cables','Tools','3D printing'])db.prepare('INSERT OR IGNORE INTO Categories VALUES(?)').run(category);
   db.prepare('INSERT INTO Migrations VALUES(?,?)').run('editable-categories-v1',Date.now());
  }
  const requests=columns('BorrowRequests');
  if(!requests.has('Kind'))db.exec("ALTER TABLE BorrowRequests ADD COLUMN Kind TEXT NOT NULL DEFAULT 'student' CHECK(Kind IN ('student','teaching'))");
  if(!requests.has('StudyDetails'))db.exec("ALTER TABLE BorrowRequests ADD COLUMN StudyDetails TEXT NOT NULL DEFAULT '{}'");
  if(!requests.has('TeachingDetails'))db.exec("ALTER TABLE BorrowRequests ADD COLUMN TeachingDetails TEXT NOT NULL DEFAULT '{}'");
  if(!columns('Stock').has('QuantityVerified'))db.exec("ALTER TABLE Stock ADD COLUMN QuantityVerified INTEGER NOT NULL DEFAULT 0 CHECK(QuantityVerified IN (0,1))");
  if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Migration would break database references.');
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}finally{db.exec('PRAGMA foreign_keys=ON');}
};

module.exports.parseCsv=parseCsv;
