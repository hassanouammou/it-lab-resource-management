const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const { createSqliteRepository } = require('../database/sqlite-repository');
const { hashPassword } = require('./lib/security');
(async()=>{
 const env=path.join(__dirname,'..','.env');if(fs.existsSync(env))process.loadEnvFile(env);
 const repo=createSqliteRepository();
 try{
  if(repo.hasAdmin())throw Error('The initial administrator already exists.');
  if(!process.stdin.isTTY)throw Error('Run this command in an interactive terminal.');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  let name,email;
  try{name=await rl.question('Administrator name: ');email=await rl.question('Email: ');}finally{rl.close();}
  let muted=false;
  const output=new Writable({write(chunk,encoding,done){if(!muted)process.stdout.write(chunk,encoding);done();}});
  const secret=readline.createInterface({input:process.stdin,output,terminal:true});
  process.stdout.write('Password (hidden): ');muted=true;
  let password,confirmation;
  try{password=await secret.question('');process.stdout.write('\nConfirm password: ');confirmation=await secret.question('');}finally{secret.close();process.stdout.write('\n');}
  if(password!==confirmation)throw Error('Passwords do not match.');
  const user=repo.createAdmin(name,email,await hashPassword(password));console.log(`Administrator created: ${user.email}. Sign in through the application.`);
 }finally{await repo.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
