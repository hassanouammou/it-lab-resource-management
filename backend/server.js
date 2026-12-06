const express = require("express");
const path = require("node:path");
const { once } = require("node:events");
const { ValidationError } = require("./lib/validation");
const { createSqliteRepository } = require("../database/sqlite-repository");
const { hashPassword, verifyPassword } = require("./lib/security");

function createApp({ repository } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use((req,res,next)=>{
    res.set({"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"});
    if(req.path.startsWith('/api')) res.set('Cache-Control','no-store');
    if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
      if(!req.is('application/json')) return res.status(415).json({error:'Send JSON requests.'});
      if(req.get('origin') && req.get('origin')!==`${req.protocol}://${req.get('host')}`) return res.status(403).json({error:'Cross-origin write blocked.'});
    }
    next();
  });
  app.use(express.json({limit:'32kb'}));
  app.use(express.static(path.join(__dirname,'..','frontend','public'),{index:false,dotfiles:'deny'}));
  let repo=repository;
  const db=()=>repo||(repo=createSqliteRepository());
  const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  const id=value=>{const result=Number(value);if(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(result))throw Object.assign(new Error('Invalid ID.'),{status:400});return result;};
  const cookie=req=>{const value=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('lab_session='));return value?.slice(12);};
  const auth=(roles,allowPending=false)=>(req,res,next)=>{
    try {
      const session=db().session(cookie(req));
      if(!session)return res.status(401).json({error:'Please sign in.'});
      req.actor=session.user;
      if(!allowPending && (session.user.status!=='active'||!session.user.active))return res.status(403).json({error:'Your account is not active. A manager must approve your registration.'});
      if(roles&&!roles.includes(session.user.role))return res.status(403).json({error:'You do not have permission for this action.'});
      if(!['GET','HEAD'].includes(req.method)&&req.get('X-CSRF-Token')!==session.csrf)return res.status(403).json({error:'Session verification failed. Refresh and try again.'});
      next();
    }catch(error){next(error);}
  };
  const staff=auth(['admin','manager']);
  const limited=new Map();
  const rateLimit=(req,res,next)=>{
    const now=Date.now();for(const [key,value]of limited)if(value.until<=now)limited.delete(key);
    const key=req.ip;const value=limited.get(key)||{count:0,until:now+15*60000};value.count++;limited.set(key,value);
    if(value.count>20)return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});next();
  };
  function signedIn(req,res,user){
    const session=db().newSession(user.id);
    res.cookie('lab_session',session.token,{httpOnly:true,sameSite:'strict',secure:req.secure||process.env.COOKIE_SECURE==='true',maxAge:12*3600000,path:'/'});
    res.json({user,csrf:session.csrf});
  }
  app.get(['/','/index.html','/frontend/index.html'],(req,res)=>res.sendFile(path.join(__dirname,'..','frontend','index.html')));
  app.get('/api/health',wrap(async(req,res)=>{await db().health();res.json({status:'ok',database:'sqlite'});}));
  app.get('/api/session',wrap((req,res)=>res.json(db().session(cookie(req))||{user:null,needsAdmin:!db().hasAdmin()})));
  app.post('/api/login',rateLimit,wrap(async(req,res)=>{
    const user=db().findLogin(req.body?.email);
    // Perform a password derivation even for unknown accounts.
    const hash=user?.PasswordHash||'00000000000000000000000000000000:'+ '00'.repeat(64);
    const valid=await verifyPassword(req.body?.password,hash);
    if(!valid||!user||user.AccountStatus==='deactivated')return res.status(401).json({error:'Invalid email or password.'});
    signedIn(req,res,db().user(user.Id));
  }));
  app.patch('/api/profile',auth(null,true),wrap((req,res)=>res.json(db().updateProfile(req.actor,req.body))));
  app.patch('/api/profile/password',auth(null,true),rateLimit,wrap(async(req,res)=>{
    const input=req.body||{};
    if(Object.keys(input).some(key=>!['currentPassword','newPassword','confirmation'].includes(key)))return res.status(400).json({error:'Only password fields can be changed here.'});
    if(input.newPassword!==input.confirmation)return res.status(400).json({error:'Passwords do not match.'});
    const current=db().findLogin(req.actor.email);
    if(!current||!await verifyPassword(input.currentPassword,current.PasswordHash))return res.status(400).json({error:'Current password is incorrect.'});
    const hash=await hashPassword(input.newPassword);
    res.json(db().changePassword(req.actor,hash,current.PasswordHash,cookie(req)));
  }));
  app.post('/api/logout',auth(null,true),wrap((req,res)=>{db().logout(cookie(req));res.clearCookie('lab_session',{path:'/'});res.json({ok:true});}));
  app.post('/api/register',rateLimit,wrap(async(req,res)=>{
    const hash=await hashPassword(req.body?.password);
    const user=db().registerStudent(req.body||{},hash);signedIn(req,res,user);
  }));
  app.post('/api/users/managers',auth(['admin']),wrap(async(req,res)=>{
    const hash=await hashPassword(req.body?.password);
    res.status(201).json(db().createManager(req.actor,req.body||{},hash));
  }));
  app.post('/api/users/:id/review',staff,wrap((req,res)=>res.json(db().reviewStudent(req.actor,id(req.params.id),req.body||{}))));
  app.get('/api/users',staff,wrap((req,res)=>res.json(db().users().filter(u=>req.actor.role==='admin'||['student','teacher'].includes(u.role)))));
  app.patch('/api/users/:id',staff,wrap((req,res)=>res.json(db().setActive(req.actor,id(req.params.id),req.body?.active))));
  app.delete('/api/users/:id',staff,wrap((req,res)=>res.json(db().deleteUser(req.actor,id(req.params.id)))));
  app.get('/api/categories',auth(),wrap((req,res)=>res.json(db().categories(req.actor))));
  app.post('/api/categories',staff,wrap((req,res)=>res.status(201).json(db().saveCategory(req.actor,req.body||{}))));
  app.patch('/api/categories',staff,wrap((req,res)=>res.json(db().saveCategory(req.actor,req.body||{},req.body?.previous??''))));
  app.delete('/api/categories',staff,wrap((req,res)=>res.json(db().deleteCategory(req.actor,req.body||{}))));
  app.get('/api/equipment',auth(),wrap((req,res)=>res.json(db().inventory(req.actor))));
  app.post('/api/equipment',staff,wrap((req,res)=>res.status(201).json(db().addEquipment(req.actor,req.body||{}))));
  app.patch('/api/equipment/:id/details',staff,wrap((req,res)=>res.json(db().editEquipment(req.actor,id(req.params.id),req.body||{}))));
  app.patch('/api/equipment/:id',staff,wrap((req,res)=>res.json(db().adjustStock(req.actor,id(req.params.id),req.body||{}))));
  app.delete('/api/equipment/:id',staff,wrap((req,res)=>res.json(db().archiveEquipment(req.actor,id(req.params.id)))));
  app.get('/api/settings',auth(),wrap((req,res)=>res.json(db().settings())));
  app.patch('/api/settings',auth(['admin']),wrap((req,res)=>res.json(db().setSettings(req.actor,req.body||{}))));
  app.get('/api/allowance',auth(['student','teacher']),wrap((req,res)=>res.json(db().allowance(req.actor.id))));
  app.get('/api/requests',auth(),wrap((req,res)=>res.json(db().requests(req.actor))));
  app.post('/api/requests',auth(),wrap((req,res)=>res.status(201).json(db().createRequest(req.actor,req.body||{}))));
  app.post('/api/requests/:id/action',auth(),wrap((req,res)=>res.json(db().actOnRequest(req.actor,id(req.params.id),req.body||{}))));
  app.post('/api/requests/:id/returns',staff,wrap((req,res)=>res.json(db().returnItems(req.actor,id(req.params.id),req.body||{}))));
  app.post('/api/returns/:id/resolve',staff,wrap((req,res)=>res.json(db().resolveMissing(req.actor,id(req.params.id),req.body?.note))));
  app.get('/api/dashboard',staff,wrap((req,res)=>res.json(db().dashboard())));
  app.get('/api/audit',staff,wrap((req,res)=>res.json(db().auditLog(req.actor))));
  app.use('/api',(req,res)=>res.status(404).json({error:'API endpoint not found.'}));
  app.use((error,req,res,next)=>{
    if(res.headersSent)return next(error);
    if(error instanceof ValidationError)return res.status(400).json({error:error.message,details:error.details});
    if(error.type==='entity.parse.failed')return res.status(400).json({error:'Request body must contain valid JSON.'});
    if(error.type==='entity.too.large')return res.status(413).json({error:'Request body is too large.'});
    if(error.status)return res.status(error.status).json({error:error.message});
    console.error('Request failed:',error);res.status(500).json({error:'Internal server error.'});
  });
  return app;
}
const app=createApp();
async function start(){
  const env=path.join(__dirname,'..','.env');if(require('node:fs').existsSync(env))process.loadEnvFile(env);
  const {backupDatabase}=require('./lib/backup');
  const snapshot=backupDatabase();if(snapshot)console.log('Pre-start backup created:',snapshot);
  const repository=createSqliteRepository();await repository.init();
  const runtime=createApp({repository});const port=Number(process.env.PORT??3000);
  if(!Number.isInteger(port)||port<0||port>65535){await repository.close();throw Error('Invalid PORT.');}
  const server=runtime.listen(port,process.env.HOST||'0.0.0.0');
  await once(server,'listening');console.log(`IT Lab Resource Management: http://localhost:${server.address().port}`);
  if(!repository.hasAdmin())console.log('Create the initial administrator: npm run admin:create');
  const expiry=setInterval(()=>{try{repository.expire();}catch(e){console.error('Reservation expiry failed:',e.message);}},60000);expiry.unref();
  const backups=setInterval(()=>{try{backupDatabase();}catch(e){console.error('Daily backup failed:',e.message);}},24*3600000);backups.unref();
  let closing=false;for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{if(closing)return;closing=true;clearInterval(expiry);clearInterval(backups);server.close(async()=>{await repository.close();process.exit(0);});});
  return server;
}
if(require.main===module)start().catch(error=>{console.error('Could not start application:',error);process.exitCode=1;});
module.exports={app,createApp,start};
