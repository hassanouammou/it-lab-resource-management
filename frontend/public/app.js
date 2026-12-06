const {t}=LabI18n;
const $=s=>document.querySelector(s);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let categories=[];
let categoryUsage=new Map();
const state={user:null,csrf:'',tab:'inventory',equipment:[],requests:[],users:[],dashboard:null,audit:[],settings:{},allowance:null,search:'',category:'all',availability:'all',sort:'name',direction:1,busy:false};
const staff=()=>['admin','manager'].includes(state.user?.role);
const teacher=()=>state.user?.role==='teacher';
const date=value=>value?new Date(value).toLocaleString(LabI18n.locale):'—';
const button=(label,action,id='',cls='')=>`<button class="btn sm ${cls}" data-action="${action}" data-id="${id}">${esc(t(label))}</button>`;
function toast(message){$('#toast').textContent=LabI18n.error(message);$('#toast').classList.add('on');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('on'),5000);}
async function api(route,{method='GET',body}={}){
 const response=await fetch('/api'+route,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok){if(response.status===401&&state.user){state.user=null;showLogin();}throw Error(data.details?Object.values(data.details).join(' '):data.error||'Request failed.');}
 return data;
}
function modal(title,body){$('#modal-content').innerHTML=`<h2>${esc(title)}</h2>${body}<div class="acts"><button class="btn" data-action="close">${esc(t("Close"))}</button></div>`;if(!$('#modal').open)$('#modal').showModal();}
function requestConfirmation({title,message,label='Confirm',destructive=false}){
 const dialog=$('#confirmation');dialog.returnValue='';dialog.classList.toggle('destructive',destructive);
 $('#confirmation-title').textContent=t(title);$('#confirmation-message').textContent=message;
 $('#confirmation-cancel').textContent=t('Cancel');$('#confirmation-accept').textContent=t(label);
 return new Promise(resolve=>{dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});dialog.showModal();$('#confirmation-cancel').focus();});
}
const field=(label,name,type='text',value='',extra='')=>`<label>${esc(t(label))}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const save=(label='Save')=>`<div class="err" data-form-error role="alert"></div><div class="acts"><button class="btn pri" type="submit">${esc(t(label))}</button></div>`;
function showLogin(needsAdmin=false){
 $('#auth').dataset.view='login';$('#auth').dataset.needsAdmin=String(needsAdmin);
 $('#auth').classList.remove('registration');
 $('#workspace').hidden=true;$('#auth').hidden=false;$('#logout').hidden=true;$('#identity').textContent='';
 $('#auth').innerHTML=`<h2>${esc(t("Sign in"))}</h2><p class="hint">${esc(t("Sign in with your faculty account."))}</p>${needsAdmin?`<p class="notice">${esc(t("Initial setup required. The administrator must run "))}<code>${esc(t("npm run admin:create"))}</code>${esc(t(" in the server terminal."))}</p>`:''}<form class="f" data-form="login">${field('Email','email','email','','required autocomplete="username"')}${field('Password','password','password','','required autocomplete="current-password"')}${save('Sign in')}</form><div class="acts"><button class="btn" data-action="register-screen">${esc(t("Create an account"))}</button></div>`;
}
function showRegistration(){
 $('#auth').dataset.view='register';
 $('#auth').classList.add('registration');
 $('#workspace').hidden=true;$('#auth').hidden=false;
 $('#auth').innerHTML=`<h2>${esc(t("Account registration"))}</h2><p class="hint">${esc(t("A manager must approve your registration."))}</p><form class="f" data-form="register"><div class="row">${field('First name','firstName','text','','required maxlength="80" autocomplete="given-name"')}${field('Last name','lastName','text','','required maxlength="80" autocomplete="family-name"')}</div><div class="row">${field('Email','email','email','','required maxlength="254" autocomplete="email"')}<label>${esc(t('Account type'))}<select name="role" required><option value="student">${esc(t('student'))}</option><option value="teacher">${esc(t('teacher'))}</option></select></label></div><div class="row">${field('Password','password','password','','required maxlength="128" autocomplete="new-password"')}${field('Confirm password','confirmation','password','','required maxlength="128" autocomplete="new-password"')}</div>${save('Submit registration')}</form><div class="acts"><button class="btn" data-action="login-screen">${esc(t("Back to sign in"))}</button></div>`;
}
function showAccountStatus(){
 $('#auth').dataset.view='status';
 $('#auth').classList.remove('registration');
 $('#workspace').hidden=true;$('#auth').hidden=false;$('#logout').hidden=false;
 $('#identity').textContent=state.user.name;
 const rejected=state.user.status==='rejected';
 $('#auth').innerHTML=`<h2>${esc(t(rejected?'Registration refused':'Registration pending'))}</h2><p>${esc(state.user.name)} · ${esc(state.user.email)}</p><div class="notice">${esc(t(rejected?'A manager has refused your registration. Contact the faculty office if you need help.':'Your registration has been submitted. A manager must approve it before you can borrow equipment.'))}</div>${state.user.decisionNote?`<p>${esc(state.user.decisionNote)}</p>`:''}<button class="btn" data-action="refresh-status">${esc(t("Check status"))}</button> ${button('My profile','profile-screen')}`;
}
async function enter(session){
 state.user=session.user;state.csrf=session.csrf;state.tab='inventory';history.replaceState(null,'','/');
 if(!state.user.active||state.user.status!=='active'){showAccountStatus();return;}
 $('#auth').hidden=true;$('#workspace').hidden=false;$('#logout').hidden=false;$('#identity').textContent=`${state.user.name} · ${t(state.user.role)}`;
 await refresh();
}
async function refresh(){
 $('#connection').textContent=t('Loading...');
 const [equipment,requests,settings,categoryList]=await Promise.all([api('/equipment'),api('/requests'),api('/settings'),api('/categories')]);
 categoryUsage=new Map(categoryList.map(category=>[category.name,category]));categories=categoryList.map(category=>category.name);if(state.category!=='all'&&!categories.includes(state.category))state.category='all';
 state.equipment=equipment;state.requests=requests;state.settings=settings;
 if(staff()){
  [state.users,state.dashboard,state.audit]=await Promise.all([api('/users'),api('/dashboard'),api('/audit')]);
 }else state.allowance=await api('/allowance');
 state.lastRefreshed=new Date();render();renderConnection();
}
function render(){
 const isOther=name=>['other','autre'].includes(name.trim().toLowerCase());
 categories.sort((a,b)=>Number(isOther(a))-Number(isOther(b))||t(a).localeCompare(t(b),LabI18n.locale,{sensitivity:'base'}));
 const tabs=[['inventory','Inventory'],['requests',staff()?'Loans & requests':'My loans & requests']];if(staff())tabs.push(['dashboard','Dashboard'],['users','Accounts'],['audit','Activity']);if(state.user.role==='admin')tabs.push(['settings','Borrowing rules']);tabs.push(['profile','My profile']);
 if($('#nav').dataset.role!==state.user.role||$('#nav').dataset.language!==LabI18n.language){
  $('#nav').innerHTML=tabs.map(([key,label])=>`<button class="btn" data-action="tab" data-id="${key}" aria-current="false">${esc(t(label))}</button>`).join('')+button('Refresh','refresh');
  $('#nav').dataset.role=state.user.role;$('#nav').dataset.language=LabI18n.language;
 }
 for(const tab of $('#nav').querySelectorAll('[data-action=tab]'))tab.setAttribute('aria-current',String(tab.dataset.id===state.tab));
 renderPanelHeading();
 $('#notice').hidden=staff();
 if(!staff()){const a=state.allowance;$('#notice').textContent=a.blocked?LabI18n.error(a.reason):teacher()?t('Your session requests require manager approval before stock is reserved.'):t('Borrowing allowance: {held}/{limit} units allocated (including reservations). {remaining} remaining.',a);}
 ({inventory:renderInventory,requests:renderRequests,dashboard:renderDashboard,users:renderUsers,audit:renderAudit,settings:renderSettings,profile:renderProfile}[state.tab])();
}
function renderPanelHeading(){
 const panels={
  inventory:['Equipment inventory','Faculty equipment register',staff()?button('Add equipment','add-equipment','','pri'):button('Request equipment','new-request','','pri')],
  requests:[staff()?'Loans & requests':'My loans & requests','Requests, collections and returns',staff()?button('Teaching loan','new-request','','pri'):button('New request','new-request','','pri')],
  dashboard:['Borrowing overview','Stock and loan activity',''],
  users:['Accounts',t('{count} registrations pending',{count:state.users.filter(user=>user.status==='pending').length}),state.user.role==='admin'?button('Create manager','create-manager','','pri'):''],
  audit:['Recent activity',state.user.role==='admin'?'All recorded activity':'Student and teacher activity',''],
  settings:['Borrowing rules','Limits and collection deadlines',''],
  profile:['My profile','Personal information and password','']
 };
 const [title,description,actions]=panels[state.tab];
 $('#panel-title').textContent=t(title);
 $('#panel-description').textContent=t(description);
 $('#panel-actions').innerHTML=actions+(state.tab==='inventory'?button('Export CSV','export'):'');
}
function switchPanel(id){
 if(id===state.tab)return;
 state.tab=id;render();
 const content=$('#content');
 if(content.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  content.getAnimations().forEach(animation=>animation.cancel());
  content.animate([{opacity:.65},{opacity:1}],{duration:140,easing:'ease-out'});
 }
}
function renderInventory(){
 const e=state.equipment,total=e.reduce((n,i)=>n+i.quantity,0),available=e.reduce((n,i)=>n+i.available,0),borrowed=e.reduce((n,i)=>n+i.borrowed,0);
 $('#content').innerHTML=`<section class="inventory-summary" aria-label="${esc(t("Inventory totals"))}"><span><b>${e.length}</b>${esc(t(" products"))}</span><span><b>${total}</b>${esc(t(" units"))}</span><span class="summary-free"><b>${available}</b>${esc(t(" available"))}</span><span><b>${borrowed}</b>${esc(t(" borrowed"))}</span></section>
 <div class="tools"><input id="search" type="search" placeholder="${esc(t("Search equipment or reference…"))}" value="${esc(state.search)}" aria-label="${esc(t("Search equipment"))}"><select id="category" aria-label="${esc(t("Category"))}"><option value="all">${esc(t("All categories"))}</option>${categories.map(c=>`<option value="${esc(c)}" ${state.category===c?'selected':''}>${esc(t(c))}</option>`).join('')}</select><select id="availability" aria-label="${esc(t("Availability"))}"><option value="all">${esc(t("All stock"))}</option><option value="available" ${state.availability==='available'?'selected':''}>${esc(t("Available"))}</option><option value="maintenance" ${state.availability==='maintenance'?'selected':''}>${esc(t("Maintenance"))}</option><option value="missing" ${state.availability==='missing'?'selected':''}>${esc(t("Missing"))}</option></select>${staff()?button('Manage categories','categories'):''}</div>
 <div class="tbl"><table><thead><tr><th data-action="sort" data-id="name" aria-label="${esc(t("Sort equipment by name"))}">${esc(t("Designation ↕"))}</th><th>${esc(t("Category"))}</th><th>${esc(t("Total"))}</th><th>${esc(t("Available"))}</th><th>${esc(t("Reserved"))}</th><th>${esc(t("Borrowed"))}</th><th>${esc(t("Maintenance / missing"))}</th><th>${esc(t("Actions"))}</th></tr></thead><tbody id="inventory-rows"></tbody></table></div><p id="empty" class="empty" hidden>${esc(t("No equipment matches."))}</p>`;
 renderRows();
}
function deleteEquipmentButton(item){
 const blocked=item.reserved>0||item.borrowed>0;
 return `<button class="btn sm danger" data-action="archive" data-id="${item.id}" ${blocked?'disabled':''} title="${esc(t(blocked?'Return or cancel all allocated units before deleting.':'Delete product'))}">${esc(t('Delete'))}</button>`;
}
function renderRows(){
 const q=state.search.toLowerCase();const rows=state.equipment.filter(i=>(state.category==='all'||i.category===state.category)&&(state.availability==='all'||i[state.availability]>0)&&[i.name,i.lot,i.articleNumber,i.serial].join(' ').toLowerCase().includes(q)).sort((a,b)=>String(a.name).localeCompare(String(b.name))*state.direction);
 $('#inventory-rows').innerHTML=rows.map(i=>`<tr><td><button class="name" data-action="equipment-info" data-id="${i.id}">${esc(i.name)}</button><div class="sub">${esc(t("Lot "))}${esc(i.lot||'—')}${esc(t(" / Art. "))}${esc(i.articleNumber||'—')}${i.serial?` · ${esc(i.serial)}`:''}</div></td><td>${esc(t(i.category))}</td><td>${i.quantity}${!i.quantityVerified?`<div class="sub stock-check">${esc(t("Stock to verify"))}</div>`:''}</td><td>${i.available}</td><td>${i.reserved}</td><td>${i.borrowed}</td><td>${i.maintenance} / ${i.missing}${i.unavailable?`<div class="sub">${i.unavailable}${esc(t(" legacy unavailable"))}</div>`:''}</td><td>${staff()?button('Modifier','edit-equipment',i.id)+button('Adjust stock','stock',i.id)+deleteEquipmentButton(i):button('Request','new-request',i.id)}</td></tr>`).join('');$('#empty').hidden=rows.length>0;
}
function renderRequests(){
 const rows=state.requests;
 $('#content').innerHTML=`<div class="tbl"><table><thead><tr><th>${esc(t("Request"))}</th>${staff()?`<th>${esc(t("Borrower / session"))}</th>`:''}<th>${esc(t("Equipment"))}</th><th>${esc(t("Status"))}</th><th>${esc(t("Return due"))}</th><th>${esc(t("Actions"))}</th></tr></thead><tbody>${rows.map(r=>`<tr><td><button class="name" data-action="request-info" data-id="${r.id}">#${r.id}</button><div class="sub">${esc(r.purpose)}</div></td>${staff()?`<td>${esc(r.studentName)}<div class="sub">${esc(r.kind==='teaching'?t("Teaching loan")+" · "+r.teaching.module:r.studentEmail)}</div></td>`:''}<td>${r.items.map(i=>`${esc(i.name)} × ${i.quantity}`).join(`<br>`)}</td><td><span class="tag" data-status="${esc(r.status)}">${esc(t(r.status))}</span>${r.overdue?`<div class="overdue">${esc(t("Overdue"))}</div>`:''}</td><td>${date(r.dueAt)}${r.status==='approved'?`<div class="sub">${esc(t("Collect by "))}${date(r.collectionUntil)}</div>`:''}</td><td><div class="actions">${requestButtons(r)}</div></td></tr>`).join('')}</tbody></table></div>${!rows.length?`<p class="empty">${esc(t("No requests yet."))}</p>`:''}`;
}
function requestButtons(r){
 let result=button('Details','request-info',r.id);
 if(staff()&&r.status==='pending')result+=button('Approve','approve',r.id,'pri')+button('Reject','reject',r.id);
 if(staff()&&r.status==='approved')result+=button('Confirm handover','handover',r.id,'pri');
 if(staff()&&r.status==='borrowed')result+=button('Record return','return',r.id,'pri');
 if(['pending','approved'].includes(r.status))result+=button('Cancel','cancel',r.id);
 return result;
}
function renderDashboard(){
 const d=state.dashboard,totals=d.totals;
 const cards=[['Available',totals.available],['Reserved',totals.reserved],['Borrowed',totals.borrowed],['Maintenance',totals.maintenance],['Missing',totals.missing],['Overdue loans',d.overdue],['Pending requests',d.pending]];
 const chart=(entries,max)=>entries.map(([name,value])=>`<div class="chart-row"><span>${esc(name)}</span><div class="chart-track"><div class="chart-fill" style="width:${max?value/max*100:0}%"></div></div><b>${value}</b></div>`).join('');
 const max=Math.max(1,...d.popular.map(p=>p.units));const timeline=d.timeline,peak=Math.max(1,...timeline.map(p=>p.loans));
 const points=timeline.map((p,i)=>`${i*600/29},${100-p.loans/peak*85}`).join(' ');
 $('#content').innerHTML=`<div class="cards">${cards.map(([name,value])=>`<div class="card"><span class="sub">${esc(t(name))}</span><strong>${value}</strong></div>`).join('')}</div><div class="split"><section class="card"><h3>${esc(t("Most borrowed equipment"))}</h3>${d.popular.length?chart(d.popular.map(p=>[p.name,p.units]),max):`<p class="hint">${esc(t("No handovers recorded yet."))}</p>`}</section><section class="card"><h3>${esc(t("Stock distribution"))}</h3>${chart(Object.entries(totals).map(([key,value])=>[t(key),value]),Math.max(1,...Object.values(totals)))}</section></div><section class="card"><h3>${esc(t("Overdue loans · last 30 days"))}</h3><svg viewBox="0 0 600 110" width="100%" height="125" role="img" aria-label="${esc(t("Overdue loans per day"))}"><polyline points="${points}" fill="none" stroke="var(--off)" stroke-width="3"/></svg><details><summary>${esc(t("View daily counts"))}</summary><div class="scroll">${timeline.map(p=>`<div class="list-entry">${p.date}: ${p.loans}${esc(t(" overdue loans"))}</div>`).join('')}</div></details></section>`;
}
function deleteUserButton(user){return `<button class="btn sm danger" data-action="user-delete" data-id="${user.id}" ${user.borrowedUnits>0?'disabled':''} title="${esc(t(user.borrowedUnits>0?'Return all borrowed equipment before deleting this account.':'Delete account'))}">${esc(t('Delete'))}</button>`;}
function renderUsers(){
 const users=[...state.users].sort((a,b)=>(b.status==='pending')-(a.status==='pending'));
 $('#content').innerHTML=`<div class="tbl"><table><thead><tr><th>${esc(t("Name"))}</th><th>${esc(t("Email"))}</th><th>${esc(t("Role"))}</th><th>${esc(t("Status"))}</th><th>${esc(t("Actions"))}</th></tr></thead><tbody>${users.map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(t(u.role))}</td><td><span class="tag" data-status="${esc(u.status)}">${esc(t(u.status))}</span>${u.decisionNote?`<div class="sub">${esc(u.decisionNote)}</div>`:''}</td><td><div class="actions">${u.role==='admin'?'—':['pending','rejected'].includes(u.status)?button('Review registration','student-approve',u.id,'pri')+(u.status==='pending'?button('Refuse','student-reject',u.id):''):button(u.active?'Deactivate':'Activate','user-active',u.id)}${u.role!=='admin'&&u.id!==state.user.id?deleteUserButton(u):''}</div></td></tr>`).join('')}</tbody></table></div><p class="hint">${esc(t("Students and teachers submit their own registration. A manager validates the account and role. The administrator creates manager accounts directly."))}</p>`;
}
const activityFieldLabels={firstName:'First name',lastName:'Last name',name:'Designation',category:'Category',serial:'Serial number',notes:'Observations',lot:'Lot',articleNumber:'Article',quantity:'Total stock',maintenance:'Maintenance',missing:'Missing',unavailable:'Unavailable'};
const unitCount=value=>t(value===1?'{count} unit':'{count} units',{count:value});
function activityChanges(entry){
 const details=entry.details,rows=[];
 for(const [key,label]of Object.entries(activityFieldLabels)){
  const before=details.before?.[key],after=details.after?details.after[key]:details[key];
  if(after!==undefined&&String(before??'')!==String(after??''))rows.push([t(label),before??'—',after??'—']);
 }
 return rows;
}
function activitySummary(entry){
 const d=entry.details,c=entry.context||{},loan=c.loan,units=loan?.items.reduce((total,item)=>total+item.quantity,0)??d.units??0;
 switch(entry.action){
  case 'inventory_classified':return t('{count} equipment records classified by type.',{count:d.equipmentCount});
  case 'category_deleted':case 'category_created':case 'category_renamed':return d.name;
  case 'requested':return t('{units} requested. Return due {date}.',{units:unitCount(units),date:date(loan?.dueAt)});
  case 'approve':return t('{units} reserved for {name}.',{units:unitCount(units),name:loan?.studentName||t('the student')});
  case 'handover':return t('{units} handed to {name}. Return due {date}.',{units:unitCount(units),name:loan?.studentName||t('the student'),date:date(loan?.dueAt)});
  case 'returned':{const counts=(d.items||[]).reduce((sum,item)=>({good:sum.good+item.good,damaged:sum.damaged+item.damaged,missing:sum.missing+item.missing}),{good:0,damaged:0,missing:0});return t('{good} good · {damaged} damaged · {missing} missing',counts);}
  case 'stock_adjusted':return t('{before} → {after} total units · {maintenance} maintenance · {missing} missing',{before:d.before?.quantity??'—',after:d.quantity,maintenance:d.maintenance,missing:d.missing});
  case 'equipment_created':return t('{units} added to inventory.',{units:unitCount(d.quantity??1)});
  case 'equipment_edited':{const changes=activityChanges(entry);return changes.length?changes.slice(0,2).map(([label,before,after])=>`${label}: ${before} → ${after}`).join(' · ')+(changes.length>2?t(' · +{count} other changes',{count:changes.length-2}):''):t('Product details saved.');}
  case 'equipment_archived':return t('Removed from the active inventory. Loan history retained.');
  case 'teacher_registered':return t('Teacher registration submitted for review.');
  case 'teacher_approved':return t('Teacher account activated. Session requests enabled.');
  case 'teacher_rejected':return t('Teacher registration refused.');
  case 'student_registered':return t('Student submitted an account registration for review.');
  case 'student_approved':return t('Student account activated. Borrowing access granted.');
  case 'student_rejected':return t('Student registration refused.');
  case 'manager_created':return t('Manager account created and activated.');
  case 'profile_updated':return t('First and last names updated.');
  case 'password_changed':return t('Password changed. Other sessions signed out.');
  case 'account_deleted':return t('Account access removed. Sessions and uncollected reservations cancelled; loan history kept.');
  case 'account_activated':return t('Account access restored.');
  case 'account_deactivated':return t('Account access disabled; uncollected reservations cancelled.');
  case 'rules_updated':return t('Borrowing limit: {units} · Collection deadline: {hours} hours',{units:unitCount(d.borrowLimit),hours:d.collectionHours});
  case 'reject':return t('Equipment request refused. No stock handed out.');
  case 'cancel':return t('Request cancelled. Any reserved stock released.');
  case 'expired':return t('Collection deadline passed. Reserved stock released.');
  case 'missing_resolved':return t('Missing-equipment incident resolved; related borrowing restriction cleared.');
  case 'admin_created':return t('Initial administrator account created.');
  default:return t('Recorded update.');
 }
}
function activityDetails(entry){
 const rows=activityChanges(entry),context=entry.context||{},details=entry.details;
 const changes=rows.length?`<table class="activity-changes"><thead><tr><th>${esc(t("Field"))}</th><th>${esc(t("Before"))}</th><th>${esc(t("After"))}</th></tr></thead><tbody>${rows.map(([label,before,after])=>`<tr><td>${esc(t(label))}</td><td>${esc(before)}</td><td>${esc(after)}</td></tr>`).join('')}</tbody></table>`:'';
 const conditions=entry.action==='returned'?(details.items||[]).map(item=>{const equipment=context.loan?.items.find(product=>product.equipmentId===item.equipmentId);return `<div class="list-entry"><b>${esc(equipment?.name||'Equipment')}</b><div>${item.good}${esc(t(" good · "))}${item.damaged}${esc(t(" damaged · "))}${item.missing}${esc(t(" missing"))}</div>${item.note?`<p>${esc(item.note)}</p>`:''}</div>`;}).join(''):'';
 const purpose=context.loan?.purpose?`<p><b>${esc(t("Purpose:"))}</b> ${esc(context.loan.purpose)}</p>`:'';
 return changes+conditions+purpose+(details.note?`<p><b>${esc(t("Reason / note:"))}</b> ${esc(details.note)}</p>`:'');
}
function renderAudit(){
 const labels={profile_updated:'Profile updated',password_changed:'Password changed',account_deleted:'Account deleted',teacher_registered:'Teacher registration submitted',teacher_approved:'Teacher approved',teacher_rejected:'Teacher refused',inventory_classified:'Inventory classified',category_deleted:'Category deleted',category_created:'Category added',category_renamed:'Category renamed',admin_created:'Administrator created',manager_created:'Manager created',student_registered:'Registration submitted',student_approved:'Student approved',student_rejected:'Student refused',account_activated:'Account activated',account_deactivated:'Account deactivated',equipment_created:'Equipment added',equipment_edited:'Equipment updated',equipment_archived:'Equipment archived',stock_adjusted:'Stock adjusted',rules_updated:'Borrowing rules updated',requested:'Equipment requested',approve:'Request approved',reject:'Request refused',cancel:'Request cancelled',handover:'Equipment handed over',returned:'Return recorded',missing_resolved:'Missing incident resolved',expired:'Reservation expired'};
 $('#content').innerHTML=`<div class="tbl"><table class="audit-table"><thead><tr><th>${esc(t("Date & time"))}</th><th>${esc(t("Action & result"))}</th><th>${esc(t("Equipment / account concerned"))}</th><th>${esc(t("Performed by"))}</th></tr></thead><tbody>${state.audit.map(entry=>{
  const c=entry.context||{},loan=c.loan,equipment=c.equipment,account=c.account;
  let subject=equipment?`<b>${esc(equipment.name)}</b><div class="sub">${esc(t("Lot "))}${esc(equipment.lot||'—')}${esc(t(" / Art. "))}${esc(equipment.articleNumber||'—')}</div>`:account?`<b>${esc(account.name)}</b><div class="sub">${esc(account.email)} · ${esc(t(account.role))}</div>`:loan?`<b>${esc(loan.studentName)}</b><div class="sub">${esc(loan.studentEmail)}</div>`:esc(t('Faculty inventory'));
  if(loan){const list=entry.action==='returned'?loan.items.filter(item=>(entry.details.items||[]).some(returned=>returned.equipmentId===item.equipmentId)):loan.items;subject+=`<div class="activity-products">${list.map(item=>`${esc(item.name)}${entry.action==='returned'?'':' × '+item.quantity}`).join(`<br>`)}</div>`;if(state.requests.some(request=>request.id===loan.id))subject+=button(t('View request #{id}',{id:loan.id}),'request-info',loan.id);}
  const detail=activityDetails(entry),note=entry.details.note||(entry.action==='returned'?(entry.details.items||[]).map(item=>item.note).filter(Boolean).join(' · '):'');
  return `<tr><td class="activity-date">${date(entry.at)}</td><td class="activity-result"><strong>${esc(t(labels[entry.action]||'Update recorded'))}</strong><p>${esc(activitySummary(entry))}</p>${note?`<div class="activity-note">${esc(note)}</div>`:''}${detail?`<details><summary>${esc(t("More information"))}</summary>${detail}</details>`:''}</td><td class="activity-subject">${subject}</td><td>${esc(entry.actor)}<div class="sub">${esc(t(entry.actorRole||'Automatic action'))}</div></td></tr>`;
 }).join('')}</tbody></table></div>${state.audit.length?'':`<p class="empty">${esc(t("No activity recorded."))}</p>`}`;
}
function profileMarkup(){
 const user=state.user,parts=user.name.split(/\s+/),firstName=user.firstName||parts[0]||'',lastName=user.lastName||parts.slice(1).join(' ');
 return `<div class="profile-grid"><section class="pipe"><h3>${esc(t('Personal information'))}</h3><p class="hint">${esc(user.email)} · ${esc(t(user.role))}</p><form class="f" data-form="profile-names"><div class="row">${field('First name','firstName','text',firstName,'required maxlength="80" autocomplete="given-name"')}${field('Last name','lastName','text',lastName,'required maxlength="80" autocomplete="family-name"')}</div>${save('Save changes')}</form></section><section class="pipe"><h3>${esc(t('Change password'))}</h3><p class="hint">${esc(t('Your other sessions will be signed out.'))}</p><form class="f" data-form="profile-password">${field('Current password','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}<div class="row">${field('New password','newPassword','password','','required maxlength="128" autocomplete="new-password"')}${field('Confirm password','confirmation','password','','required maxlength="128" autocomplete="new-password"')}</div>${save('Change password')}</form></section></div>`;
}
function renderProfile(){$('#content').innerHTML=profileMarkup();}
function renderSettings(){ $('#content').innerHTML=`<section class="pipe settings-panel"><form class="f" data-form="settings">${field('Maximum units per student (including approved reservations)','borrowLimit','number',state.settings.borrowLimit,'min="1" max="1000" required')}${field('Collection deadline after approval (hours)','collectionHours','number',state.settings.collectionHours,'min="1" max="168" required')}<p class="hint">${esc(t("Students with overdue loans or unresolved missing equipment cannot request or collect more units. Reducing the limit does not cancel existing loans."))}</p>${save()}</form></section>`; }
function referenceWarning(form){
 const node=$('#reference-warning');if(!node||!form)return;
 const lot=form.elements.lot?.value.trim(),article=form.elements.articleNumber?.value.trim();
 const duplicates=lot&&article?state.equipment.filter(item=>item.id!==Number(form.dataset.id)&&item.lot===lot&&item.articleNumber===article):[];
 node.textContent=duplicates.length?t('This lot and article reference is already used. Check the designation; saving is still allowed.'):t('Paper references are optional. Each product has its own internal ID.');
}
function categoryManager(){modal(t('Manage categories'),`<p class="hint">${esc(t('Rename a category to update all its equipment.'))}</p><div class="scroll">${categories.map(name=>`<div class="list-entry category-entry"><span>${esc(t(name))}</span><div class="actions">${button('Rename','category-edit',esc(name))}${button('Delete','category-delete',esc(name))}</div></div>`).join('')}</div><div class="acts">${button('Add category','category-add','','pri')}</div>`);}
function categoryDelete(name){
 const usage=categoryUsage.get(name),used=(usage?.equipmentCount||0)>0;
 const message=used?t('This category is used by {count} equipment records, including {archived} archived. Choose a replacement before deleting it.',{count:usage.equipmentCount,archived:usage.archivedCount}):t('This category is not used by any equipment. You can delete it.');
 modal(t('Delete category'),`<form class="f" data-form="category-delete" data-name="${esc(name)}"><p>${esc(t('Delete category {name}?',{name:t(name)}))}</p><p class="${used?'notice':'hint'}" role="status">${esc(message)}</p>${used?`<p class="hint">${esc(t('All equipment and its history will be kept in the replacement category.'))}</p>`:''}<label>${esc(t('Replacement category'))}<select name="replacement" ${used?'required':''}><option value="">${esc(t(used?'Choose a replacement category':'None (empty category only)'))}</option>${categories.filter(category=>category!==name).map(category=>`<option value="${esc(category)}">${esc(t(category))}</option>`).join('')}</select></label>${save('Delete category')}</form>`);
}
function categoryForm(previous=''){modal(t(previous?'Rename category':'Add category'),`<form class="f" data-form="category" data-previous="${esc(previous)}">${field('Category','name','text',previous,'required maxlength="80"')}${save()}</form>`);}
const teachingLabels={teacher:'Teacher',module:'Module',academicYear:'Academic year',semester:'Semester',programme:'Programme',level:'Level',sheetNumber:'Sheet number',collectionAt:'Planned collection'};
function teachingFields(){return `<fieldset class="teaching-fields"><legend>${esc(t('Teaching session'))}</legend><div class="row">${field('Teacher','teacher','text',teacher()?state.user.name:'',`required maxlength="200" ${teacher()?'readonly':''}`)}${field('Module','module','text','','required maxlength="160"')}</div><div class="row">${field('Academic year','academicYear','text','','maxlength="20" placeholder="2026 / 2027"')}${field('Semester','semester','text','','maxlength="40"')}</div><div class="row">${field('Programme','programme','text','',`${teacher()?'required':''} maxlength="80"`)}${field('Level','level','text','',`${teacher()?'required':''} maxlength="40"`)}</div><div class="row">${field('Sheet number','sheetNumber','text','','maxlength="80"')}${field('Planned collection','collectionAt','datetime-local','',teacher()?'required':'')}</div></fieldset>`;}
function teachingSummary(r){if(r.kind!=='teaching')return '';return `<section class="session-summary"><h3>${esc(t('Teaching session'))}</h3><dl>${Object.entries(teachingLabels).filter(([key])=>r.teaching[key]).map(([key,label])=>`<div><dt>${esc(t(label))}</dt><dd>${esc(key==='collectionAt'?date(r.teaching[key]):r.teaching[key])}</dd></div>`).join('')}</dl></section>`;}
function loanSheet(r){return `<section class="loan-sheet"><h3>${esc(t('Equipment handover and return sheet'))} #${r.id}</h3><div class="tbl"><table><thead><tr>${['Lot','Article','Designation','Current total stock','Requested','Handed over','Returned','Missing','Outstanding:'].map(label=>`<th>${esc(t(label))}</th>`).join('')}</tr></thead><tbody>${r.items.map(item=>{const e=state.equipment.find(e=>e.id===item.equipmentId);const handed=['borrowed','completed'].includes(r.status);return `<tr><td>${esc(e?.lot||'—')}</td><td>${esc(e?.articleNumber||'—')}</td><td>${esc(item.name)}</td><td>${e?.quantityVerified?e.quantity:esc(t('To verify'))}</td><td>${item.quantity}</td><td>${handed?item.quantity:0}</td><td>${item.good+item.damaged}</td><td>${item.missing}</td><td>${handed?item.outstanding:0}</td></tr>`;}).join('')}</tbody></table></div><p class="hint">${esc(t('Missing units are listed separately from returned units. See the condition details below.'))}</p><div class="print-signatures"><p>${esc(t('Handover: date and signature'))}<br><br>__________________</p><p>${esc(t('Return: date and signature'))}<br><br>__________________</p></div><div class="acts">${button('Print sheet','print-loan')}</div></section>`;}
function studyFields(){return `<div class="row"><label>${esc(t('Request type'))}<select name="studyType" required>${[['practical','Practical work (TP)'],['project','Project'],['pfe','Final-year project (PFE)']].map(([value,label])=>`<option value="${value}">${esc(t(label))}</option>`).join('')}</select></label>${field('Module / project','studyModule','text','','required maxlength="160"')}</div>`;}
function studySummary(r){if(!r.study?.type)return '';const labels={practical:'Practical work (TP)',project:'Project',pfe:'Final-year project (PFE)'};return `<p><b>${esc(t('Request type'))}:</b> ${esc(t(labels[r.study.type]||r.study.type))}<br><b>${esc(t('Module / project'))}:</b> ${esc(r.study.module)}</p>`;}
function reviewRegistration(id){const user=state.users.find(user=>user.id===Number(id));if(!user)return;modal(t('Review registration'),`<form class="f" data-form="registration-approve" data-id="${id}"><p><b>${esc(user.name)}</b><br>${esc(user.email)}</p><p class="hint">${esc(t('Requested role'))}: ${esc(t(user.role))}. ${esc(t('Verify the identity and select the role to approve.'))}</p><label>${esc(t('Approved role'))}<select name="role" required>${['student','teacher'].map(role=>`<option value="${role}" ${role===user.role?'selected':''}>${esc(t(role))}</option>`).join('')}</select></label>${save('Approve registration')}</form>`);}
function newRequest(id=''){
 if(!staff()&&state.allowance.blocked){toast(state.allowance.reason);return;}
 modal(t(staff()||teacher()?'Teaching loan':'Request equipment'),`<form class="f" data-form="request"><p class="hint">${esc(t("Submitting a request does not reserve stock. A manager must approve it, then confirm collection."))}</p>${staff()||teacher()?teachingFields():studyFields()}<div id="cart"></div><button class="btn" type="button" data-action="cart-add">${esc(t("Add another product"))}</button>${field('Purpose','purpose','text','','required maxlength="500"')}${field('Expected return','dueAt','datetime-local','','required')}${save('Submit request')}</form>`);addCart(id);
}
function addCart(id=''){
 const row=document.createElement('div');row.className='cart-row';row.innerHTML=`<select name="equipmentId" aria-label="${esc(t("Product"))}" required><option value="">${esc(t("Choose equipment"))}</option>${state.equipment.map(i=>`<option value="${i.id}" ${String(i.id)===String(id)?'selected':''}>${esc(i.name)} (${i.available}${esc(t(" available)"))}</option>`).join('')}</select><input aria-label="${esc(t("Quantity"))}" name="quantity" type="number" min="1" max="100000" value="1" required><button type="button" class="btn" data-action="cart-remove" aria-label="${esc(t("Remove product"))}">×</button>`;$('#cart').append(row);
}
function requestInfo(id){
 const r=state.requests.find(r=>r.id===Number(id));
 modal(t('Request #{id}',{id:r.id}),`<div class="print-heading"><h2>${esc(t('Faculty of Sciences, Agadir'))}</h2><p>${esc(t('IT Centre of Excellence'))}</p></div><p>${esc(r.studentName)} · <span class="tag">${esc(t(r.status))}</span></p><p>${esc(r.purpose)}</p><p>${esc(t("Expected return: "))}${date(r.dueAt)}</p>${r.note?`<p>${esc(r.note)}</p>`:''}${studySummary(r)}${teachingSummary(r)}${loanSheet(r)}<div>${r.items.map(i=>`<div class="list-entry"><b>${esc(i.name)}</b> · ${i.quantity}${esc(t(" requested"))}<div class="sub">${esc(t("Good: "))}${i.good}${esc(t(" · Damaged: "))}${i.damaged}${esc(t(" · Missing: "))}${i.missing}${['borrowed','completed'].includes(r.status)?` · ${esc(t("Outstanding:"))} ${i.outstanding}`:''}</div></div>`).join('')}</div><h3>${esc(t("Returns"))}</h3>${r.returns.map(returned=>`<div class="list-entry">${date(returned.at)}${returned.actor?` · ${esc(returned.actor)}`:''}<br>${esc(t("Good "))}${returned.good}${esc(t(", damaged "))}${returned.damaged}${esc(t(", missing "))}${returned.missing}<p>${esc(returned.note)}</p>${returned.missing&&!returned.missingResolved?(staff()?button('Resolve missing incident','resolve',returned.id):`<span class="overdue">${esc(t("Missing incident awaiting resolution"))}</span>`):''}</div>`).join('')||`<p class="hint">${esc(t("No returns recorded."))}</p>`}${staff()&&r.history.length?`<section class="screen-only"><h3>${esc(t("Activity"))}</h3><ul class="hist">${r.history.map(h=>`<li>${esc(t(h.action))} · ${esc(h.actor)} · ${date(h.at)}</li>`).join('')}</ul></section>`:''}`);
}
function returnModal(id){
 const r=state.requests.find(r=>r.id===Number(id));modal(t('Record return — #{id}',{id}),`<form class="f" data-form="return" data-id="${id}"><p class="hint">${esc(t("Enter only units accounted for now. Leave units still borrowed unrecorded. Damaged units automatically enter maintenance."))}</p>${r.items.filter(i=>i.outstanding).map(i=>`<div class="return-row" data-equipment="${i.equipmentId}"><b>${esc(i.name)}</b><p class="hint">${i.outstanding}${esc(t(" outstanding"))}</p><div class="return-counts">${field('Good','good','number',0,`min="0" max="${i.outstanding}" required`)}${field('Damaged','damaged','number',0,`min="0" max="${i.outstanding}" required`)}${field('Missing','missing','number',0,`min="0" max="${i.outstanding}" required`)}</div><label>${esc(t("Condition note"))}<textarea name="note" maxlength="500" placeholder="${esc(t("Required for damaged or missing units"))}"></textarea></label></div>`).join('')}${save('Save return')}</form>`);
}
function equipmentForm(item=null){
 const value=item||{};
 modal(item?t('Edit — {name}',{name:item.name}):t('Add equipment'),`<form class="f" data-form="${item?'edit-equipment':'equipment'}" data-id="${item?.id||''}"><div class="row">${field('Lot','lot','text',value.lot||'','maxlength="40"')}${field('Article number','articleNumber','text',value.articleNumber||'','maxlength="40"')}</div><p id="reference-warning" class="hint" role="status"></p>${field('Designation','name','text',value.name||'','required maxlength="80"')}<label>${esc(t("Category"))}<select name="category">${categories.map(c=>`<option value="${esc(c)}" ${c===value.category?'selected':''}>${esc(t(c))}</option>`).join('')}</select></label>${item?'':field('Quantity','quantity','number',1,'min="1" max="100000" required')}${field('Serial number (individual units only)','serial','text',value.serial||'','maxlength="40"')}<label>${esc(t("Observations"))}<textarea name="notes" maxlength="200">${esc(value.notes||'')}</textarea></label>${item?`<p class="hint">${esc(t("Quantities remain unchanged here. Use Adjust stock for stock corrections."))}</p>`:''}${save(item?'Save changes':'Add equipment')}</form>`);
}
const actions={
 close:()=>$('#modal').close(),tab:switchPanel,refresh,
 'profile-screen':()=>{if(state.user.active&&state.user.status==='active')switchPanel('profile');else modal(t('My profile'),profileMarkup());},
 categories:categoryManager,'category-delete':categoryDelete,'category-add':()=>categoryForm(),'category-edit':name=>categoryForm(name),'print-loan':()=>window.print(),
 sort:()=>{state.direction*=-1;renderRows();},'new-request':newRequest,'cart-add':()=>addCart(),
 'equipment-info':id=>{const i=state.equipment.find(i=>i.id===Number(id));modal(i.name,`<p>${esc(t("Lot "))}${esc(i.lot||'—')}${esc(t(" · Article "))}${esc(i.articleNumber||'—')}</p><p>${esc(t(i.category))} · ${esc(i.serial||t('No serial'))}</p><p>${esc(i.notes||'')}</p><p class="hint">${esc(t('Internal ID'))}: #${i.id}${!i.quantityVerified?' · '+esc(t('Stock to verify')):''}</p><p>${i.available}${esc(t(" available / "))}${i.quantity}${esc(t(" total · "))}${i.borrowed}${esc(t(" borrowed · "))}${i.reserved}${esc(t(" reserved"))}</p>`);},
 'request-info':requestInfo,return:returnModal,
 'add-equipment':()=>equipmentForm(),
 'edit-equipment':id=>equipmentForm(state.equipment.find(i=>i.id===Number(id))),
 stock:id=>{const i=state.equipment.find(i=>i.id===Number(id));modal(t('Adjust stock — {name}',{name:i.name}),`<form class="f" data-form="stock" data-id="${id}"><p class="hint">${esc(t("Reserved "))}${i.reserved}${esc(t(" · borrowed "))}${i.borrowed}${esc(t(". Total includes all conditions. Reduce maintenance after repairing a unit; good units become available automatically."))}</p>${field('Total units','quantity','number',i.quantity,'min="0" required')}${field('Maintenance','maintenance','number',i.maintenance,'min="0" required')}${field('Missing','missing','number',i.missing,'min="0" required')}${field('Legacy unavailable units','unavailable','number',i.unavailable,'min="0" required')}${field('Reason for adjustment','note','text','','required maxlength="500"')}${save('Update stock')}</form><div class="acts">${deleteEquipmentButton(i)}</div>`);},
 archive:async id=>{const item=state.equipment.find(item=>item.id===Number(id));if(!item)return;if(item.reserved||item.borrowed){toast('Return or cancel all allocated units before archiving.');return;}if(!await requestConfirmation({title:'Delete product',message:t('Delete {name} from inventory? Its loan history will be preserved.',{name:item.name}),label:'Delete product',destructive:true}))return;await api('/equipment/'+id,{method:'DELETE',body:{}});$('#modal').close();await refresh();},
 'register-screen':showRegistration,'login-screen':()=>showLogin(),
 'refresh-status':async()=>{const session=await api('/session');if(session.user)await enter(session);else{state.user=null;showLogin();}},
 'create-manager':()=>modal(t('Create manager account'),`<form class="f" data-form="manager">${field('First name','firstName','text','','required maxlength="80"')}${field('Last name','lastName','text','','required maxlength="80"')}${field('Email','email','email','','required maxlength="254"')}${field('Password','password','password','','required maxlength="128" autocomplete="new-password"')}${save('Create manager')}</form>`),
 'student-approve':reviewRegistration,
 'student-reject':id=>modal(t('Refuse registration'),`<form class="f" data-form="student-review" data-id="${id}">${field('Reason','note','text','','required maxlength="500"')}${save('Refuse registration')}</form>`),
 'user-delete':async id=>{const user=state.users.find(user=>user.id===Number(id));if(!user)return;if(!await requestConfirmation({title:'Delete account',message:t('Delete the account of {name} ({email})? Access will be removed and pending requests and reservations cancelled. Loan history will be kept.',{name:user.name,email:user.email}),label:'Delete account',destructive:true}))return;await api('/users/'+id,{method:'DELETE',body:{}});await refresh();toast('Account deleted.');},
 'user-active':async id=>{const user=state.users.find(u=>u.id===Number(id));if(!await requestConfirmation({title:user.active?'Deactivate account':'Activate account',message:t('{action} {name}?',{action:t(user.active?'Deactivate':'Activate'),name:user.name}),label:user.active?'Deactivate':'Activate',destructive:user.active}))return;await api('/users/'+id,{method:'PATCH',body:{active:!user.active}});await refresh();},
 resolve:id=>modal(t('Resolve missing-equipment incident'),`<form class="f" data-form="resolve" data-id="${id}"><p class="hint">${esc(t("This clears the borrowing restriction. If the equipment was found, also update its missing stock count."))}</p>${field('Resolution explanation','note','text','','required maxlength="500"')}${save('Resolve incident')}</form>`),
 export:()=>{const headers=['lot','articleNumber','name','category','serial','quantity','available','reserved','borrowed','maintenance','missing'];const cell=value=>{let text=String(value??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};const csv=[headers,...state.equipment.map(i=>headers.map(h=>i[h]))].map(row=>row.map(cell).join(',')).join('\r\n');const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));link.download='inventory.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),0);}
};
for(const action of ['approve','reject','handover','cancel'])actions[action]=id=>modal(t(action==='handover'?'Confirm physical handover':action[0].toUpperCase()+action.slice(1)+' request'),`<form class="f" data-form="decision" data-action="${action}" data-id="${id}"><p class="hint">${esc(t(action==='approve'?'Approval reserves stock. It does not mean equipment has been collected.':action==='handover'?'Confirm that all approved units have physically been handed to the borrower.':''))}</p>${field(action==='reject'?'Reason (required)':'Note','note','text','',`${action==='reject'?'required':''} maxlength="500"`)}${save('Confirm')}</form>`);
document.addEventListener('click',async event=>{
 const element=event.target.closest('[data-action]');if(!element||element.tagName==='FORM'||state.busy)return;
 const action=element.dataset.action;if(action==='cart-remove'){element.closest('.cart-row').remove();return;}
 if(!actions[action])return;
 state.busy=true;try{await actions[action](element.dataset.id);if(modalActions.has(action)&&$('#modal').open)modalOpener={action,id:element.dataset.id};referenceWarning($('#modal form'));}catch(error){toast(error.message);}finally{state.busy=false;}
});
document.addEventListener('input',event=>{if(['lot','articleNumber'].includes(event.target.name))referenceWarning(event.target.form);if(event.target.id==='search'){state.search=event.target.value;renderRows();}});
document.addEventListener('change',event=>{if(event.target.id==='category'||event.target.id==='availability'){state[event.target.id]=event.target.value;renderRows();}});
document.addEventListener('submit',async event=>{
 const form=event.target.closest('[data-form]');if(!form)return;event.preventDefault();if(state.busy)return;state.busy=true;
 const submit=form.querySelector('[type=submit]');submit.disabled=true;const errorNode=form.querySelector('[data-form-error]');errorNode.textContent='';errorNode.dataset.message='';
 try{
  const data=Object.fromEntries(new FormData(form));let result;
  switch(form.dataset.form){
   case 'login':result=await api('/login',{method:'POST',body:data});await enter(result);return;
   case 'profile-names':
    state.user=await api('/profile',{method:'PATCH',body:data});
    $('#identity').textContent=state.user.active?`${state.user.name} · ${t(state.user.role)}`:state.user.name;
    for(const key of ['firstName','lastName'])form.elements[key].value=state.user[key];
    state.users=state.users.map(user=>user.id===state.user.id?{...user,...state.user}:user);
    if(!state.user.active)showAccountStatus();toast('Profile updated.');return;
   case 'profile-password':
    if(data.newPassword!==data.confirmation)throw Error('Passwords do not match.');
    await api('/profile/password',{method:'PATCH',body:data});form.reset();toast('Password changed. Your other sessions have been signed out.');return;
   case 'register':if(data.password!==data.confirmation)throw Error('Passwords do not match.');result=await api('/register',{method:'POST',body:data});await enter(result);return;
   case 'category-delete':await api('/categories',{method:'DELETE',body:{name:form.dataset.name,replacement:data.replacement}});break;
   case 'category':await api('/categories',{method:form.dataset.previous?'PATCH':'POST',body:{name:data.name,previous:form.dataset.previous||undefined}});break;
   case 'manager':await api('/users/managers',{method:'POST',body:data});break;
   case 'registration-approve':await api('/users/'+form.dataset.id+'/review',{method:'POST',body:{action:'approve',role:data.role}});break;
   case 'student-review':await api('/users/'+form.dataset.id+'/review',{method:'POST',body:{action:'reject',note:data.note}});break;
   case 'edit-equipment':await api('/equipment/'+form.dataset.id+'/details',{method:'PATCH',body:data});break;
   case 'equipment':await api('/equipment',{method:'POST',body:{...data,quantity:Number(data.quantity)}});break;
   case 'stock':for(const key of ['quantity','maintenance','missing','unavailable'])data[key]=Number(data[key]);await api('/equipment/'+form.dataset.id,{method:'PATCH',body:data});break;
   case 'settings':await api('/settings',{method:'PATCH',body:{borrowLimit:Number(data.borrowLimit),collectionHours:Number(data.collectionHours)}});break;
   case 'request':if(staff()||teacher())data.teaching=Object.fromEntries(['teacher','module','academicYear','semester','programme','level','sheetNumber','collectionAt'].map(key=>[key,data[key]]));else data.study={type:data.studyType,module:data.studyModule};data.items=[...form.querySelectorAll('.cart-row')].map(row=>({equipmentId:Number(row.querySelector('[name=equipmentId]').value),quantity:Number(row.querySelector('[name=quantity]').value)}));data.dueAt=new Date(data.dueAt).toISOString();await api('/requests',{method:'POST',body:data});break;
   case 'decision':await api('/requests/'+form.dataset.id+'/action',{method:'POST',body:{action:form.dataset.action,note:data.note}});break;
   case 'return':data.items=[...form.querySelectorAll('.return-row')].map(row=>({equipmentId:Number(row.dataset.equipment),good:Number(row.querySelector('[name=good]').value),damaged:Number(row.querySelector('[name=damaged]').value),missing:Number(row.querySelector('[name=missing]').value),note:row.querySelector('[name=note]').value})).filter(i=>i.good+i.damaged+i.missing>0);await api('/requests/'+form.dataset.id+'/returns',{method:'POST',body:data});break;
   case 'resolve':await api('/returns/'+form.dataset.id+'/resolve',{method:'POST',body:data});break;

  }
  $('#modal').close();await refresh();toast('Saved.');
 }catch(error){errorNode.dataset.message=error.message;errorNode.textContent=LabI18n.error(error.message);}
 finally{state.busy=false;submit.disabled=false;}
});
$('#logout').onclick=async()=>{try{await api('/logout',{method:'POST',body:{}});state.user=null;state.csrf='';$('#modal').close();showLogin();}catch(error){toast(error.message);}};
const modalActions=new Set(['equipment-info','request-info','add-equipment','edit-equipment','new-request','stock','categories','category-add','category-edit','category-delete','profile-screen','create-manager','student-approve','student-reject','resolve','approve','reject','handover','cancel','return']);
let modalOpener=null;
function renderConnection(){if(state.lastRefreshed)$('#connection').textContent=t('Last refreshed at {time}.',{time:state.lastRefreshed.toLocaleTimeString(LabI18n.locale,{hour:'2-digit',minute:'2-digit'})});}
function applyTheme(theme){
 document.documentElement.dataset.theme=theme;
 const icon=theme==='dark'?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>':'<path d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z"/>';
 $('#theme').innerHTML=`<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`;
 $('#theme').title=t(theme==='dark'?'Switch to light mode':'Switch to dark mode');$('#theme').setAttribute('aria-label',$('#theme').title);$('#theme').setAttribute('aria-pressed',String(theme==='dark'));
}
function updateLanguageControls(){
 document.documentElement.lang=LabI18n.language;$('#language').value=LabI18n.language;$('#language').setAttribute('aria-label',t('Language'));
 $('h1 small').textContent=t('Resource management / Faculty IT center');$('#logout').textContent=t('Sign out');$('#nav').setAttribute('aria-label',t('Main navigation'));
 applyTheme(document.documentElement.dataset.theme||'light');
}
function captureFields(root){return [...root.querySelectorAll('input,select,textarea')].filter(el=>el.name).map(el=>({name:el.name,value:el.value,checked:el.checked}));}
function restoreFields(root,fields){const offsets={};for(const field of fields){const matches=[...root.querySelectorAll('input,select,textarea')].filter(el=>el.name===field.name);const el=matches[offsets[field.name]||0];offsets[field.name]=(offsets[field.name]||0)+1;if(el){el.value=field.value;if(el.type==='checkbox'||el.type==='radio')el.checked=field.checked;}}}
$('#language').onchange=()=>{
 if(state.busy){$('#language').value=LabI18n.language;return;}
 const workspaceFields=captureFields($('#content')),authFields=captureFields($('#auth')),modalFields=captureFields($('#modal')),cartRows=$('#modal').querySelectorAll('.cart-row').length,open=$('#modal').open;
 const errors=[...document.querySelectorAll('[data-form-error]')].map(el=>el.dataset.message||el.textContent);
 LabI18n.setLanguage($('#language').value);updateLanguageControls();
 if(!$('#workspace').hidden){$('#identity').textContent=`${state.user.name} · ${t(state.user.role)}`;render();renderConnection();}
 else if($('#auth').dataset.view==='register')showRegistration();else if($('#auth').dataset.view==='status')showAccountStatus();else showLogin($('#auth').dataset.needsAdmin==='true');
 restoreFields($('#auth'),authFields);restoreFields($('#content'),workspaceFields);
 if(open&&modalOpener){actions[modalOpener.action](modalOpener.id);while($('#modal').querySelectorAll('.cart-row').length<cartRows)addCart();restoreFields($('#modal'),modalFields);}
 [...document.querySelectorAll('[data-form-error]')].forEach((el,index)=>{el.dataset.message=errors[index]||'';el.textContent=LabI18n.error(errors[index]||'');});
};
updateLanguageControls();
let preferredTheme='light';try{preferredTheme=localStorage.getItem('itlab.theme')||'light';}catch{}
applyTheme(preferredTheme==='dark'?'dark':'light');
$('#theme').onclick=()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';applyTheme(theme);try{localStorage.setItem('itlab.theme',theme);}catch{}};
(async()=>{try{const session=await api('/session');if(session.user)await enter(session);else showLogin(session.needsAdmin);}catch(error){showLogin();toast(error.message);}})();
