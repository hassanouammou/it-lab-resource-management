const { token, digest } = require("../backend/lib/security");
const { validateEquipment } = require("../backend/lib/validation");
function fail(message, status = 400) { const e = new Error(message); e.status = status; throw e; }
function integer(value, label, min = 0, max = 100000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(`${label} must be an integer from ${min} to ${max}.`);
  return value;
}
function text(value, label, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail(`${label} is required (maximum ${max} characters).`);
  return value.trim();
}
function email(value) {
  const result = text(value, "Email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail("Enter a valid email address.");
  return result;
}
module.exports = function managementRepository(db, base, transaction) {
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function audit(actor, action, details = {}, requestId = null, equipmentId = null) {
    run("INSERT INTO Audit(ActorId,Action,Details,At,RequestId,EquipmentId) VALUES(?,?,?,?,?,?)", actor?.id ?? null, action, JSON.stringify(details), Date.now(), requestId, equipmentId);
  }
  const publicUser = row => row && ({ id: row.Id, name: row.Name, email: row.Email, role: row.Role, active: !!row.Active, firstName:row.FirstName, lastName:row.LastName, status:row.DeletedAt?'deleted':row.AccountStatus, decisionNote:row.DecisionNote });
  function expire() {
    const now = Date.now();
    // Atomic expiry; historical expiry is recorded at the collection deadline.
    transaction(() => {
      for (const row of all("SELECT Id,CollectionUntil FROM BorrowRequests WHERE Status='approved' AND CollectionUntil<=?", now)) {
        run("UPDATE BorrowRequests SET Status='expired',UpdatedAt=? WHERE Id=?", now, row.Id);
        run("INSERT INTO Audit(Action,Details,At,RequestId) VALUES('expired','{}',?,?)", row.CollectionUntil, row.Id);
      }
      run("DELETE FROM Sessions WHERE ExpiresAt<=?", now);
    });
  }
  const categoryNames=()=>new Set(all('SELECT Name FROM Categories').map(row=>row.Name));
  function stock(id) {
    const row = get("SELECT e.*,s.Quantity,s.QuantityVerified,s.Maintenance,s.Missing,s.Unavailable,s.Archived FROM Equipment e JOIN Stock s ON s.EquipmentId=e.Id WHERE e.Id=?", id);
    if (!row) fail("Equipment not found.", 404);
    const held = get(`SELECT coalesce(sum(CASE WHEN r.Status='approved' THEN i.Quantity ELSE 0 END),0) Reserved,
      coalesce(sum(CASE WHEN r.Status='borrowed' THEN i.Quantity-i.Good-i.Damaged-i.Missing ELSE 0 END),0) Borrowed
      FROM RequestItems i JOIN BorrowRequests r ON r.Id=i.RequestId WHERE i.EquipmentId=?`, id);
    return { id:row.Id, name:row.Name, category:row.Category, serial:row.SerialNumber, notes:row.Notes,
      lot:row.Lot, articleNumber:row.ArticleNumber, updated:row.UpdatedAt, history:all("SELECT Status,ChangedAt FROM EquipmentStatusHistory WHERE EquipmentId=? ORDER BY Id",id).map(h=>({status:h.Status,at:h.ChangedAt})), quantity:row.Quantity, maintenance:row.Maintenance, missing:row.Missing, unavailable:row.Unavailable,
      quantityVerified:!!row.QuantityVerified, archived:!!row.Archived, reserved:held.Reserved, borrowed:held.Borrowed,
      available:row.Quantity-row.Maintenance-row.Missing-row.Unavailable-held.Reserved-held.Borrowed };
  }
  function eligibility(studentId, extra = 0, exclude = 0) {
    const user = get("SELECT * FROM Users WHERE Id=?", studentId);
    if (!user?.Active || user.AccountStatus!=='active') fail("This borrower account is inactive.", 409);
    const overdue = get(`SELECT count(*) N FROM BorrowRequests r JOIN RequestItems i ON i.RequestId=r.Id
      WHERE r.StudentId=? AND r.Status='borrowed' AND r.DueAt<? AND i.Quantity>i.Good+i.Damaged+i.Missing`, studentId, Date.now()).N;
    const missing = get(`SELECT count(*) N FROM Returns t JOIN BorrowRequests r ON r.Id=t.RequestId
      WHERE r.StudentId=? AND t.Missing>0 AND t.MissingResolved=0`, studentId).N;
    const held = get(`SELECT coalesce(sum(CASE WHEN r.Status='approved' THEN i.Quantity ELSE i.Quantity-i.Good-i.Damaged-i.Missing END),0) N
      FROM BorrowRequests r JOIN RequestItems i ON i.RequestId=r.Id WHERE r.StudentId=? AND r.Status IN ('approved','borrowed') AND r.Id<>?`, studentId, exclude).N;
    const limit = user.Role==='teacher'?null:get("SELECT BorrowLimit FROM Settings WHERE Id=1").BorrowLimit;
    return { held, limit, remaining: limit===null?null:Math.max(0, limit-held), blocked: overdue>0 || missing>0, reason:overdue ? "Return your overdue equipment before requesting more." : missing ? "A missing-equipment incident must be resolved by a manager." : limit!==null&&extra+held>limit ? `Borrowing limit exceeded (${limit} units, including reservations).` : "" };
  }
  function enforce(student, quantity, exclude = 0) { const result=eligibility(student, quantity, exclude); if(result.reason) fail(result.reason,409); }
  function request(id, viewer) {
    const row=get("SELECT r.*,u.Name StudentName,u.Email StudentEmail FROM BorrowRequests r JOIN Users u ON u.Id=r.StudentId WHERE r.Id=?",id);
    if(!row) fail("Request not found.",404);
    const items=all("SELECT i.*,e.Name,e.SerialNumber FROM RequestItems i JOIN Equipment e ON e.Id=i.EquipmentId WHERE i.RequestId=?",id).map(i=>({equipmentId:i.EquipmentId,name:i.Name,serial:i.SerialNumber,quantity:i.Quantity,good:i.Good,damaged:i.Damaged,missing:i.Missing,outstanding:i.Quantity-i.Good-i.Damaged-i.Missing}));
    const result={id:row.Id,studentId:row.StudentId,studentName:row.Kind==='teaching'?JSON.parse(row.TeachingDetails).teacher:row.StudentName,studentEmail:row.Kind==='teaching'?'':row.StudentEmail,study:JSON.parse(row.StudyDetails),kind:row.Kind,teaching:JSON.parse(row.TeachingDetails),status:row.Status,purpose:row.Purpose,dueAt:row.DueAt,collectionUntil:row.CollectionUntil,createdAt:row.CreatedAt,note:row.DecisionNote,items,
      overdue:row.Status==='borrowed' && row.DueAt<Date.now() && items.some(i=>i.outstanding>0),
      returns:all("SELECT t.*,u.Name ActorName FROM Returns t JOIN Users u ON u.Id=t.ActorId WHERE RequestId=? ORDER BY t.Id",id).map(t=>({id:t.Id,equipmentId:t.EquipmentId,good:t.Good,damaged:t.Damaged,missing:t.Missing,note:t.Note,at:t.At,actor:t.ActorName,missingResolved:!!t.MissingResolved})),
      history:all("SELECT a.Action,a.Details,a.At,u.Name,u.Role ActorRole FROM Audit a LEFT JOIN Users u ON u.Id=a.ActorId WHERE RequestId=? ORDER BY a.Id",id).map(a=>({action:a.Action,details:JSON.parse(a.Details),at:a.At,actor:a.Name||'System',actorRole:a.ActorRole}))};
    if(viewer){
      result.history=result.history.filter(h=>viewer.role==='admin'||viewer.role==='manager'&&['student','teacher'].includes(h.actorRole)).map(({actorRole,...h})=>h);
      if(viewer.role!=='admin')result.returns=result.returns.map(({actor,...entry})=>entry);
    }
    return result;
  }
  return Object.assign(base, {
    expire,
    categories:actor=>all(`SELECT c.Name name,
      (SELECT count(*) FROM Equipment e WHERE e.Category=c.Name) equipmentCount,
      (SELECT count(*) FROM Equipment e JOIN Stock s ON s.EquipmentId=e.Id WHERE e.Category=c.Name AND s.Archived=1) archivedCount
      FROM Categories c ORDER BY c.Name COLLATE NOCASE`).map(category=>actor&&!['admin','manager'].includes(actor.role)?{name:category.name}:category),
    deleteCategory(actor,input) {return transaction(()=>{
      if(!['admin','manager'].includes(actor.role))fail('Not authorized.',403);
      const category=get('SELECT Name FROM Categories WHERE Name=?',text(input.name,'Category',80));
      if(!category)fail('Category not found.',404);
      const count=get('SELECT count(*) N FROM Equipment WHERE Category=?',category.Name).N;
      let replacement=null;
      if(input.replacement!==undefined&&input.replacement!==null&&input.replacement!==''){
        replacement=get('SELECT Name FROM Categories WHERE Name=?',text(input.replacement,'Category',80));
        if(!replacement)fail('Category not found.',404);
        if(replacement.Name===category.Name)fail('Choose a different replacement category.');
      }
      if(count&&!replacement)fail('This category contains equipment, including archived records. Choose a replacement category.',409);
      if(count)run('UPDATE Equipment SET Category=?,UpdatedAt=? WHERE Category=?',replacement.Name,Date.now(),category.Name);
      run('DELETE FROM Categories WHERE Name=?',category.Name);
      audit(actor,'category_deleted',{name:category.Name,replacement:replacement?.Name||null,equipmentCount:count});
      return {deleted:true,name:category.Name,replacement:replacement?.Name||null,equipmentCount:count};
    });},
    saveCategory(actor,input,previous=null) {return transaction(()=>{
      if(!['admin','manager'].includes(actor.role))fail('Not authorized.',403);
      const name=text(input.name,'Category',80);
      if(previous!==null){const current=get('SELECT Name FROM Categories WHERE Name=?',text(previous,'Category',80));if(!current)fail('Category not found.',404);previous=current.Name;}
      const existing=get('SELECT Name FROM Categories WHERE Name=?',name);
      if(existing&&existing.Name!==previous)fail('This category already exists.',409);
      if(previous!==null){
        run('UPDATE Categories SET Name=? WHERE Name=?',name,previous);
        run('UPDATE Equipment SET Category=?,UpdatedAt=? WHERE Category=?',name,Date.now(),previous);
      }else run('INSERT INTO Categories VALUES(?)',name);
      audit(actor,previous===null?'category_created':'category_renamed',{before:previous,name});return {name};
    });},
    hasAdmin: () => !!get("SELECT Id FROM Users WHERE Role='admin'"),
    createAdmin(name, address, hash) { return transaction(()=>{
      if(get("SELECT Id FROM Users WHERE Role='admin'")) fail("An administrator already exists.",409);
      const id=Number(run("INSERT INTO Users(Name,Email,PasswordHash,Role,CreatedAt) VALUES(?,?,?,'admin',?)",text(name,'Name',80),email(address),hash,Date.now()).lastInsertRowid);
      const actor=publicUser(get("SELECT * FROM Users WHERE Id=?",id)); audit(actor,'admin_created'); return actor;
    });},
    user: id => publicUser(get("SELECT * FROM Users WHERE Id=?",id)),
    findLogin(address) { return get("SELECT * FROM Users WHERE Email=? AND DeletedAt IS NULL",typeof address==='string'?address.toLowerCase().trim():''); },
    updateProfile(actor,input) {return transaction(()=>{
      const current=get('SELECT * FROM Users WHERE Id=? AND DeletedAt IS NULL',actor.id);
      if(!current||current.AccountStatus==='deactivated')fail('Please sign in.',401);
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['firstName','lastName'].includes(key)))fail('Only first and last names can be changed here.');
      const firstName=text(input.firstName,'First name',80),lastName=text(input.lastName,'Last name',80);
      run('UPDATE Users SET FirstName=?,LastName=?,Name=? WHERE Id=?',firstName,lastName,firstName+' '+lastName,actor.id);
      audit(actor,'profile_updated',{userId:actor.id,before:{firstName:current.FirstName,lastName:current.LastName},after:{firstName,lastName}});return this.user(actor.id);
    });},
    changePassword(actor,hash,expectedHash,sessionToken) {return transaction(()=>{
      const current=get('SELECT * FROM Users WHERE Id=? AND DeletedAt IS NULL',actor.id);
      const session=get('SELECT UserId FROM Sessions WHERE TokenHash=? AND ExpiresAt>?',digest(sessionToken),Date.now());
      if(!current||current.AccountStatus==='deactivated'||session?.UserId!==actor.id)fail('Please sign in.',401);
      if(current.PasswordHash!==expectedHash)fail('Your password has changed. Please try again.',409);
      run('UPDATE Users SET PasswordHash=? WHERE Id=?',hash,actor.id);
      run('DELETE FROM Sessions WHERE UserId=? AND TokenHash<>?',actor.id,digest(sessionToken));
      audit(actor,'password_changed',{userId:actor.id});return {ok:true};
    });},
    newSession(userId) {
      const value=token(),csrf=token();
      run("INSERT INTO Sessions VALUES(?,?,?,?)",digest(value),userId,csrf,Date.now()+12*3600000);
      return {token:value,csrf};
    },
    session(value) {
      if(!value) return null;
      const row=get("SELECT u.*,s.Csrf FROM Sessions s JOIN Users u ON u.Id=s.UserId WHERE s.TokenHash=? AND s.ExpiresAt>? AND u.DeletedAt IS NULL AND (u.Active=1 OR u.AccountStatus IN ('pending','rejected'))",digest(value),Date.now());
      return row?{user:publicUser(row),csrf:row.Csrf}:null;
    },
    logout(value) {if(value)run("DELETE FROM Sessions WHERE TokenHash=?",digest(value));},
    users:()=>all("SELECT * FROM Users WHERE DeletedAt IS NULL ORDER BY Role,Name").map(row=>({...publicUser(row),borrowedUnits:get(`SELECT coalesce(sum(i.Quantity-i.Good-i.Damaged-i.Missing),0) N FROM BorrowRequests r JOIN RequestItems i ON i.RequestId=r.Id WHERE r.StudentId=? AND r.Status='borrowed'`,row.Id).N})),
    deleteUser(actor,id) {expire();return transaction(()=>{
      if(!['admin','manager'].includes(actor.role))fail('Not authorized.',403);
      const target=get('SELECT * FROM Users WHERE Id=? AND DeletedAt IS NULL',id);if(!target)fail('User not found.',404);
      if(target.Role==='admin'||target.Id===actor.id)fail('The administrator and your own account cannot be deleted.',403);
      if(actor.role==='manager'&&!['student','teacher'].includes(target.Role))fail('Managers can only delete students and teachers.',403);
      const outstanding=get(`SELECT coalesce(sum(i.Quantity-i.Good-i.Damaged-i.Missing),0) N FROM BorrowRequests r JOIN RequestItems i ON i.RequestId=r.Id WHERE r.StudentId=? AND r.Status='borrowed'`,id).N;
      if(outstanding)fail('Return all borrowed equipment before deleting this account.',409);
      const now=Date.now();
      for(const loan of all("SELECT Id FROM BorrowRequests WHERE StudentId=? AND Status IN ('pending','approved')",id)){
        run("UPDATE BorrowRequests SET Status='cancelled',UpdatedAt=?,DecisionNote=? WHERE Id=?",now,'Account deleted.',loan.Id);
        audit(actor,'cancel',{note:'Account deleted.'},loan.Id);
      }
      run("UPDATE Users SET Active=0,AccountStatus='deactivated',DeletedAt=? WHERE Id=?",now,id);
      run('DELETE FROM Sessions WHERE UserId=?',id);
      audit(actor,'account_deleted',{userId:id});return {deleted:true,id};
    });},
    setActive(actor,id,active) {return transaction(()=>{
      const user=get("SELECT * FROM Users WHERE Id=?",id);if(!user||user.DeletedAt)fail('User not found.',404);
      if(actor.id===id || user.Role==='admin')fail('The administrator cannot be deactivated.');
      if(actor.role==='manager' && !['student','teacher'].includes(user.Role))fail('Managers can only manage students and teachers.',403);
      if(['pending','rejected'].includes(user.AccountStatus))fail('Review this registration before activating it.',409);
      if(typeof active!=='boolean')fail('Active must be true or false.');
      run("UPDATE Users SET Active=?,AccountStatus=? WHERE Id=?",active?1:0,active?'active':'deactivated',id);run("DELETE FROM Sessions WHERE UserId=?",id);
      if(!active)run("UPDATE BorrowRequests SET Status='cancelled',UpdatedAt=? WHERE StudentId=? AND Status IN ('pending','approved')",Date.now(),id);
      audit(actor,active?'account_activated':'account_deactivated',{userId:id});return publicUser(get("SELECT * FROM Users WHERE Id=?",id));
    });},
    registerStudent(input,hash) {return transaction(()=>{
      const firstName=text(input.firstName,'First name',80),lastName=text(input.lastName,'Last name',80),address=email(input.email);
      const existing=get('SELECT Id FROM Users WHERE Email=? AND DeletedAt IS NULL',address);
      if(existing)fail('This email is already registered. Sign in to view your account status.',409);
      const id=Number(run("INSERT INTO Users(Name,FirstName,LastName,Email,PasswordHash,Role,Active,AccountStatus,CreatedAt) VALUES(?,?,?,?,?,?,0,'pending',?)",firstName+' '+lastName,firstName,lastName,address,hash,input.role==='teacher'?'teacher':'student',Date.now()).lastInsertRowid);
      const student=this.user(id);audit(student,student.role+'_registered');return student;
    });},
    createManager(actor,input,hash) {return transaction(()=>{
      if(actor.role!=='admin')fail('Only the administrator can create managers.',403);
      const firstName=text(input.firstName,'First name',80),lastName=text(input.lastName,'Last name',80),address=email(input.email);
      if(get("SELECT Id FROM Users WHERE Email=? AND DeletedAt IS NULL",address))fail('This email is already registered.',409);
      const id=Number(run("INSERT INTO Users(Name,FirstName,LastName,Email,PasswordHash,Role,Active,AccountStatus,CreatedAt) VALUES(?,?,?,?,?,'manager',1,'active',?)",firstName+' '+lastName,firstName,lastName,address,hash,Date.now()).lastInsertRowid);
      audit(actor,'manager_created',{userId:id});return this.user(id);
    });},
    reviewStudent(actor,id,input) {return transaction(()=>{
      if(!['admin','manager'].includes(actor.role))fail('Not authorized.',403);
      const student=get("SELECT * FROM Users WHERE Id=?",id);
      if(!student||student.DeletedAt||!['student','teacher'].includes(student.Role))fail('Registration not found.',404);
      if(!['pending','rejected'].includes(student.AccountStatus))fail('This registration has already been reviewed.',409);
      if(!['approve','reject'].includes(input.action))fail('Choose approve or reject.');
      const note=input.action==='reject'?text(input.note,'Rejection reason'):'';
      const active=input.action==='approve';
      const role=active?(input.role??student.Role):student.Role;if(!['student','teacher'].includes(role))fail('Choose student or teacher.');
      run("UPDATE Users SET Active=?,AccountStatus=?,DecisionNote=?,Role=? WHERE Id=?",active?1:0,active?'active':'rejected',note,role,id);
      audit(actor,role+(active?'_approved':'_rejected'),{userId:id,note,requestedRole:student.Role,approvedRole:active?role:null});return this.user(id);
    });},
    inventory(actor) {expire();return all("SELECT EquipmentId FROM Stock WHERE Archived=0 ORDER BY EquipmentId DESC").map(s=>stock(s.EquipmentId));},
    addEquipment(actor,input) {return transaction(()=>{
      const item=validateEquipment({...input,status:'available'},{categories:categoryNames()});const quantity=integer(input.quantity??1,'Quantity',1);
      if(item.serial && quantity!==1)fail('Serial-numbered equipment must have quantity 1. Create a separate entry for each serial number.');
      if(item.serial&&get("SELECT Id FROM Equipment WHERE SerialNumber=?",item.serial))fail('This serial number is already registered.',409);
      const reference=value=>value==null||value===''?null:text(value,'Reference',40);
      const lot=reference(input.lot),article=reference(input.articleNumber);
      const now=Date.now(),id=Number(run("INSERT INTO Equipment(Name,Category,SerialNumber,Status,Notes,CreatedAt,UpdatedAt) VALUES(?,?,?,'available',?,?,?)",item.name,item.category,item.serial,item.notes,now,now).lastInsertRowid);
      run("UPDATE Equipment SET Lot=?,ArticleNumber=? WHERE Id=?",lot,article,id);
      run("INSERT INTO Stock(EquipmentId,Quantity,QuantityVerified) VALUES(?,?,1)",id,quantity);run("INSERT INTO EquipmentStatusHistory(EquipmentId,Status,ChangedAt) VALUES(?,'available',?)",id,now);audit(actor,'equipment_created',{quantity},null,id);return stock(id);
    });},
    editEquipment(actor,id,input) {return transaction(()=>{
      const current=stock(id);if(current.archived)fail('This product is archived.',409);
      if(Object.keys(input).some(key=>!['name','category','serial','notes','lot','articleNumber'].includes(key)))fail('Only product details can be edited here. Use Adjust stock for quantities.');
      const item=validateEquipment({...current,...input,status:'available'},{categories:categoryNames()});
      const optional=(value,label)=>value==null||value===''?null:text(value,label,40);
      const lot=optional(input.lot===undefined?current.lot:input.lot,'Lot'),article=optional(input.articleNumber===undefined?current.articleNumber:input.articleNumber,'Article number');
      if(item.serial&&current.quantity>1)fail('Serial-numbered equipment must have quantity 1.');
      if(item.serial&&get("SELECT Id FROM Equipment WHERE SerialNumber=? AND Id<>?",item.serial,id))fail('This serial number is already registered.',409);
      run("UPDATE Equipment SET Name=?,Category=?,SerialNumber=?,Notes=?,Lot=?,ArticleNumber=?,UpdatedAt=? WHERE Id=?",item.name,item.category,item.serial,item.notes,lot,article,Date.now(),id);
      audit(actor,'equipment_edited',{before:{name:current.name,category:current.category,serial:current.serial,notes:current.notes,lot:current.lot,articleNumber:current.articleNumber},after:{...item,lot,articleNumber:article}},null,id);
      return stock(id);
    });},
    adjustStock(actor,id,input) {expire();return transaction(()=>{
      const current=stock(id);if(current.archived)fail('This product is archived.',409);
      const quantity=integer(input.quantity,'Quantity'),maintenance=integer(input.maintenance,'Maintenance'),missing=integer(input.missing,'Missing'),unavailable=integer(input.unavailable??0,'Unavailable');
      const note=text(input.note,'Adjustment reason');
      if(current.serial&&quantity>1)fail('Serial-numbered equipment cannot contain multiple units.');
      if(quantity<maintenance+missing+unavailable+current.reserved+current.borrowed)fail('Stock cannot be reduced below reserved, borrowed or unavailable units.',409);
      run("UPDATE Stock SET Quantity=?,Maintenance=?,Missing=?,Unavailable=?,QuantityVerified=1 WHERE EquipmentId=?",quantity,maintenance,missing,unavailable,id);
      run("UPDATE Equipment SET UpdatedAt=? WHERE Id=?",Date.now(),id);audit(actor,'stock_adjusted',{before:current,quantity,maintenance,missing,unavailable,note},null,id);return stock(id);
    });},
    archiveEquipment(actor,id) {expire();return transaction(()=>{
      const item=stock(id);if(item.borrowed||item.reserved)fail('Return or cancel all allocated units before archiving.',409);
      run("UPDATE Stock SET Archived=1 WHERE EquipmentId=?",id);audit(actor,'equipment_archived',{},null,id);return {archived:true};
    });},
    settings:()=>get("SELECT BorrowLimit borrowLimit,CollectionHours collectionHours FROM Settings WHERE Id=1"),
    setSettings(actor,input) {integer(input.borrowLimit,'Borrowing limit',1,1000);integer(input.collectionHours,'Collection deadline',1,168);return transaction(()=>{run("UPDATE Settings SET BorrowLimit=?,CollectionHours=? WHERE Id=1",input.borrowLimit,input.collectionHours);audit(actor,'rules_updated',input);return this.settings();});},
    allowance(student) {expire();return eligibility(student);},
    requests(actor) {expire();return all("SELECT Id FROM BorrowRequests WHERE (? IN ('admin','manager') OR StudentId=?) ORDER BY Id DESC",actor.role,actor.id).map(r=>request(r.Id,actor));},
    createRequest(actor,input) {expire();return transaction(()=>{
      const kind=actor.role==='student'?'student':'teaching';
      const teaching={},study={};
      if(kind==='student'&&input.study!==undefined){if(!['practical','project','pfe'].includes(input.study?.type))fail('Choose practical work, project or final-year project.');study.type=input.study.type;study.module=text(input.study.module,'Module',160);}
      if(kind==='teaching'){
        for(const [key,label,max] of [['teacher','Teacher',200],['module','Module',160]])teaching[key]=text(key==='teacher'&&actor.role==='teacher'?actor.name:input.teaching?.[key],label,max);
        for(const [key,label,max] of [['academicYear','Academic year',20],['semester','Semester',40],['programme','Programme',80],['level','Level',40],['sheetNumber','Sheet number',80]]){
          const value=input.teaching?.[key];teaching[key]=value==null||value===''?'':text(value,label,max);
        }
        if(input.teaching?.collectionAt){const at=Date.parse(input.teaching.collectionAt);if(!Number.isFinite(at))fail('Choose a valid collection date.');teaching.collectionAt=at;}
      }
      if(actor.role==='teacher'){for(const key of ['programme','level'])teaching[key]=text(input.teaching?.[key],key==='programme'?'Programme':'Level',80);if(!teaching.collectionAt)fail('Choose a valid collection date.');}
      const purpose=text(input.purpose,'Purpose'),dueAt=Date.parse(input.dueAt);
      if(teaching.collectionAt&&teaching.collectionAt>=dueAt)fail('Collection must be before the return deadline.');
      if(!Number.isFinite(dueAt)||dueAt<=Date.now()||dueAt>Date.now()+180*86400000)fail('Choose a future return date within 180 days.');
      if(!Array.isArray(input.items)||!input.items.length||input.items.length>30)fail('Choose between 1 and 30 products.');
      const ids=new Set();let total=0;
      for(const i of input.items){integer(i.equipmentId,'Equipment ID',1);integer(i.quantity,'Requested quantity',1);if(ids.has(i.equipmentId))fail('A product can appear only once.');ids.add(i.equipmentId);const item=stock(i.equipmentId);if(item.archived)fail('This equipment is archived.',409);total+=i.quantity;}
      if(['student','teacher'].includes(actor.role))enforce(actor.id,total);const now=Date.now();const id=Number(run("INSERT INTO BorrowRequests(StudentId,Purpose,DueAt,CreatedAt,UpdatedAt,Kind,TeachingDetails,StudyDetails) VALUES(?,?,?,?,?,?,?,?)",actor.id,purpose,dueAt,now,now,kind,JSON.stringify(teaching),JSON.stringify(study)).lastInsertRowid);
      for(const i of input.items)run("INSERT INTO RequestItems(RequestId,EquipmentId,Quantity) VALUES(?,?,?)",id,i.equipmentId,i.quantity);
      audit(actor,'requested',{units:total},id);return request(id,actor);
    });},
    actOnRequest(actor,id,input) {expire();return transaction(()=>{
      const r=request(id),action=input.action;
      if(!['admin','manager'].includes(actor.role)&&(r.studentId!==actor.id||action!=='cancel'))fail('Not authorized.',403);
      let status;
      if(action==='cancel'&&['pending','approved'].includes(r.status))status='cancelled';
      else if(action==='reject'&&['admin','manager'].includes(actor.role)&&r.status==='pending'){text(input.note,'Rejection reason');status='rejected';}
      else if(action==='approve'&&['admin','manager'].includes(actor.role)&&r.status==='pending'){
        if(r.dueAt<=Date.now())fail('The requested return date has passed.',409);
        const total=r.items.reduce((n,i)=>n+i.quantity,0);if(['student','teacher'].includes(this.user(r.studentId)?.role))enforce(r.studentId,total,id);
        for(const i of r.items){const item=stock(i.equipmentId);if(item.archived||item.available<i.quantity)fail(`Not enough available units of ${item.name}.`,409);}
        const until=Math.min(r.dueAt,Date.now()+this.settings().collectionHours*3600000);
        run("UPDATE BorrowRequests SET CollectionUntil=? WHERE Id=?",until,id);status='approved';
      }else if(action==='handover'&&['admin','manager'].includes(actor.role)&&r.status==='approved'){
        if(['student','teacher'].includes(this.user(r.studentId)?.role))enforce(r.studentId,r.items.reduce((n,i)=>n+i.quantity,0),id);status='borrowed';
      }else fail('This action is not allowed for the current request status.',409);
      const note=typeof input.note==='string'?input.note.trim():'';if(note.length>500)fail('Note is too long.');
      run("UPDATE BorrowRequests SET Status=?,UpdatedAt=?,DecisionNote=? WHERE Id=?",status,Date.now(),note,id);
      audit(actor,action,{note},id);return request(id,actor);
    });},
    returnItems(actor,id,input) {return transaction(()=>{
      const r=request(id);if(r.status!=='borrowed')fail('Only handed-over loans can be returned.',409);
      if(!Array.isArray(input.items)||!input.items.length)fail('Enter returned quantities.');
      const seen=new Set();
      for(const result of input.items){
        integer(result.equipmentId,'Equipment ID',1);if(seen.has(result.equipmentId))fail('Duplicate return product.');seen.add(result.equipmentId);
        const item=r.items.find(i=>i.equipmentId===result.equipmentId);if(!item)fail('This product is not in the loan.');
        const good=integer(result.good,'Good'),damaged=integer(result.damaged,'Damaged'),missing=integer(result.missing,'Missing'),total=good+damaged+missing;
        if(!total||total>item.outstanding)fail('Returned quantities exceed the outstanding loan or are zero.');
        const note=typeof result.note==='string'?result.note.trim():'';if(note.length>500)fail('Note is too long.');if((damaged||missing)&&!note)fail('A note is required for damaged or missing units.');
        run("UPDATE RequestItems SET Good=Good+?,Damaged=Damaged+?,Missing=Missing+? WHERE RequestId=? AND EquipmentId=?",good,damaged,missing,id,item.equipmentId);
        run("UPDATE Stock SET Maintenance=Maintenance+?,Missing=Missing+? WHERE EquipmentId=?",damaged,missing,item.equipmentId);
        run("INSERT INTO Returns(RequestId,EquipmentId,Good,Damaged,Missing,Note,ActorId,At) VALUES(?,?,?,?,?,?,?,?)",id,item.equipmentId,good,damaged,missing,note,actor.id,Date.now());
      }
      if(request(id).items.every(i=>!i.outstanding))run("UPDATE BorrowRequests SET Status='completed',UpdatedAt=? WHERE Id=?",Date.now(),id);
      audit(actor,'returned',input,id);return request(id,actor);
    });},
    resolveMissing(actor,id,note) {return transaction(()=>{text(note,'Resolution reason');const row=get("SELECT * FROM Returns WHERE Id=? AND Missing>0 AND MissingResolved=0",id);if(!row)fail('Open missing-equipment incident not found.',404);run("UPDATE Returns SET MissingResolved=1 WHERE Id=?",id);audit(actor,'missing_resolved',{returnId:id,note},row.RequestId);return {resolved:true};});},
    auditLog(actor) {
      if(!actor||!['admin','manager'].includes(actor.role))fail('Not authorized.',403);
      return all("SELECT a.*,u.Name Actor,u.Role ActorRole FROM Audit a LEFT JOIN Users u ON u.Id=a.ActorId WHERE (?='admin' OR u.Role IN ('student','teacher')) ORDER BY a.Id DESC LIMIT 200",actor.role).map(a=>{
        const details=JSON.parse(a.Details);
        const equipmentId=a.EquipmentId || (a.Action==='missing_resolved'?get("SELECT EquipmentId FROM Returns WHERE Id=?",details.returnId)?.EquipmentId:null);
        const equipment=equipmentId?get("SELECT Id id,Name name,Lot lot,ArticleNumber articleNumber FROM Equipment WHERE Id=?",equipmentId):null;
        const accountId=['student_registered','teacher_registered','admin_created'].includes(a.Action)?a.ActorId:details.userId;
        const account=Number.isSafeInteger(accountId)?get("SELECT Id id,Name name,Email email,Role role FROM Users WHERE Id=?",accountId):null;
        const loan=a.RequestId?get("SELECT r.Id id,r.Purpose purpose,r.DueAt dueAt,u.Name studentName,u.Email studentEmail FROM BorrowRequests r JOIN Users u ON u.Id=r.StudentId WHERE r.Id=?",a.RequestId):null;
        if(loan){const teaching=get('SELECT Kind,TeachingDetails FROM BorrowRequests WHERE Id=?',a.RequestId);if(teaching.Kind==='teaching'){loan.studentName=JSON.parse(teaching.TeachingDetails).teacher;loan.studentEmail='';}}
        if(loan)loan.items=all("SELECT i.EquipmentId equipmentId,e.Name name,e.Lot lot,e.ArticleNumber articleNumber,i.Quantity quantity FROM RequestItems i JOIN Equipment e ON e.Id=i.EquipmentId WHERE i.RequestId=?",a.RequestId);
        return {id:a.Id,action:a.Action,actor:a.Actor||'System',actorRole:a.ActorRole,at:a.At,requestId:a.RequestId,equipmentId:a.EquipmentId,details,context:{equipment:equipment||null,account:account||null,loan:loan||null}};
      });
    },
    dashboard() {
      expire();const inventory=this.inventory(),requests=this.requests({role:'manager',id:0});
      const totals={available:0,reserved:0,borrowed:0,maintenance:0,missing:0,unavailable:0};for(const item of inventory)for(const key of Object.keys(totals))totals[key]+=item[key];
      const popular=all(`SELECT e.Name name,sum(i.Quantity) units,count(*) loans FROM RequestItems i JOIN Equipment e ON e.Id=i.EquipmentId JOIN BorrowRequests r ON r.Id=i.RequestId WHERE r.Status IN ('borrowed','completed') GROUP BY e.Id ORDER BY units DESC LIMIT 8`);
      const timeline=[];const today=new Date();today.setUTCHours(0,0,0,0);
      for(let day=29;day>=0;day--){const start=today.getTime()-day*86400000,end=day===0?Date.now():start+86400000-1;
        const count=get(`SELECT count(DISTINCT r.Id) N FROM BorrowRequests r JOIN RequestItems i ON i.RequestId=r.Id
          JOIN Audit a ON a.RequestId=r.Id AND a.Action='handover' AND a.At<=?
          WHERE r.DueAt<? AND i.Quantity>coalesce((SELECT sum(t.Good+t.Damaged+t.Missing) FROM Returns t WHERE t.RequestId=r.Id AND t.EquipmentId=i.EquipmentId AND t.At<=?),0)`,end,end,end).N;
        timeline.push({date:new Date(start).toISOString().slice(0,10),loans:count});}
      return {totals,popular,timeline,overdue:requests.filter(r=>r.overdue).length,pending:requests.filter(r=>r.status==='pending').length};
    }
  });
};
