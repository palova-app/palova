const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const base = process.env.CASH_UI_BASE || 'http://demo.localhost:3000';
const manual = process.argv.includes('--manual');
if (!['localhost','demo.localhost','127.0.0.1'].includes(new URL(base).hostname)) throw Error('Local frontend required');
const output = path.join(__dirname,'artifacts','cash-integration');
fs.mkdirSync(output,{recursive:true});
const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris'}).format(new Date());
const club = { id:'cash-ui',slug:'demo',name:'Club Test Caisse',address:'Adresse fictive',timezone:'Europe/Paris',accentColor:'#086c65',backgroundTint:'neutral',defaultThemeMode:'light',status:'ACTIVE',sitePublished:true,
  cashUi:{common:true,sales:true,day:true},quickPaymentMethods:['CARD','CASH','MEMBER'],customPaymentMethods:['Carte cadeau'],offPeakHours:null,
  memberBookingDays:14,publicBookingDays:7,cancellationCutoffHours:24,refundOnCancelWithinCutoff:true,requireOnlinePayment:false,requireCardFingerprint:false,levelSystemEnabled:false,
  clubSports:[{id:'cs',slotStepMin:30,durationsMin:[60],sport:{id:'padel',key:'padel',name:'Padel',resourceNoun:'Terrain',defaultSlotStepMin:30,defaultDurationsMin:[60],surfaces:[],hasLighting:false},resources:[{id:'court',name:'Terrain 1',attributes:{},price:'40.00',openHour:8,closeHour:22}]}] };
const resource = {...club.clubSports[0].resources[0],isActive:true,clubSport:club.clubSports[0],offPeakPrice:null};
const members=['Alice','Boris','Chloé','David'].map((name,i)=>({id:'m'+i,userId:'u'+i,firstName:name,lastName:'Test',email:'synthetic'+i+'@example.invalid',status:'ACTIVE'}));
const rv={id:'resa-ui',resourceId:'court',startTime:today+'T16:00:00Z',endTime:today+'T17:00:00Z',type:'COURT',status:'CONFIRMED',title:null,totalPrice:'40.00',dueAmount:'40.00',paidAmount:'0.00',resource,user:{id:'u0',firstName:'Alice',lastName:'Test',email:members[0].email},payments:[],participants:members.map((m,i)=>({id:'part'+i,userId:m.userId,firstName:m.firstName,lastName:m.lastName,isOrganizer:i===0,share:'10.00',paid:'0.00',outstanding:'10.00'}))};
const payments=[], refunds=[], events=[];
const day={businessDate:today,open:false,closed:false,openingFloatCents:0,cashInCents:0,cashOutCents:0,expectedCents:0,countedCents:null,varianceCents:null,note:null,closedAt:null,openedByUserId:null,closedByUserId:null,version:0,snapshotComplete:true};
let failedPayment=false, failedDay=false, paymentPosts=0;
function addPayment(body,reservation=true) {
  const payment={id:'payment-'+(payments.length+1),amount:Number(body.amount).toFixed(2),method:body.method,participantId:body.participantId??null,payerName:body.payerName??null,note:body.note??null,createdAt:new Date().toISOString(),status:'CAPTURED',refundedAmount:'0.00',receiptNo:'TEST-'+(payments.length+1),voucherStatus:null,voucherRef:null,voucherIssuer:null,
    reservation:reservation?{id:rv.id,startTime:rv.startTime,endTime:rv.endTime,resource:{name:'Terrain 1'},user:rv.user}:null,memberPackage:null};
  payments.push(payment);
  if(reservation) { rv.payments.push(payment); rv.paidAmount=(Number(rv.paidAmount)+Number(payment.amount)).toFixed(2);
    const p=rv.participants.find(p=>p.id===body.participantId); if(p){p.paid=(Number(p.paid)+Number(payment.amount)).toFixed(2);p.outstanding=Math.max(0,10-Number(p.paid)).toFixed(2);}
  } return payment;
}
function getDay(date=today) {
  const input=Math.round(payments.filter(p=>p.method==='CASH').reduce((s,p)=>s+Number(p.amount),0)*100), out=Math.round(refunds.filter(r=>r.method==='CASH').reduce((s,r)=>s+Number(r.amount),0)*100);
  return {...day,businessDate:date,liveCashInCents:input,liveCashOutCents:out,...(!day.closed?{cashInCents:input,cashOutCents:out,expectedCents:day.openingFloatCents+input-out}:{})};
}
function getCaisse(){
 const money=new Set(['CASH','CARD','TRANSFER','OTHER','CHEQUE','CLUB','VOUCHER']);
 const totalsByMethod={};for(const p of payments)totalsByMethod[p.method]=((Number(totalsByMethod[p.method])||0)+Number(p.amount)-Number(p.refundedAmount)).toFixed(2);
 const collected=payments.filter(p=>money.has(p.method)).reduce((s,p)=>s+Number(p.amount)-Number(p.refundedAmount),0).toFixed(2);
 return {date:today,payments,refunds,totalsByMethod,collected,refunded:refunds.reduce((s,r)=>s+Number(r.amount),0).toFixed(2)};
}
(async()=>{
 const browser=await chromium.launch({headless:!manual});
 const context=await browser.newContext({viewport:{width:1440,height:1050},locale:'fr-FR',timezoneId:'Europe/Paris'});
 await context.addCookies([{name:'pv_session',value:'fixture',url:base,httpOnly:true},{name:'pv_auth',value:'1',url:base}]);
 await context.route('**/api/**', async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,body=req.postData()?JSON.parse(req.postData()):{};
  let result=[];
  if(p==='/api/clubs/demo')result=club;
  else if(p==='/api/me/clubs')result=[{clubId:club.id,role:'ADMIN',club}];
  else if(p.endsWith('/profile'))result={id:'operator',firstName:'Camille',lastName:'Test',email:'synthetic@example.invalid'};
  else if(p.endsWith('/admin')||p.endsWith('/admin/'))result=club;
  else if(p.endsWith('/admin/resources'))result=[resource];
  else if(p.endsWith('/admin/reservations')&&req.method()==='GET')result={reservations:[rv],summary:{total:'40',paid:rv.paidAmount,paidTotal:rv.paidAmount,outstanding:String(40-Number(rv.paidAmount))}};
  else if(p.endsWith('/payments')&&req.method()==='POST'){
    paymentPosts++; if(failedPayment){failedPayment=false;return route.abort('failed');}
    result=addPayment(body);
  } else if(p.endsWith('/refunds')&&req.method()==='POST'){
    const id=p.split('/').at(-2),payment=payments.find(x=>x.id===id);
    const amount=Number(body.amount);
    if(!payment||!Number.isFinite(amount)||amount<=0||amount>Number(payment.amount)-Number(payment.refundedAmount))return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'REFUND_EXCEEDS_PAID'})});
    payment.refundedAmount=(Number(payment.refundedAmount)+amount).toFixed(2);
    payment.status=Number(payment.refundedAmount)>=Number(payment.amount)?'REFUNDED':'PARTIALLY_REFUNDED';
    if(payment.reservation)rv.paidAmount=(Number(rv.paidAmount)-amount).toFixed(2);
    const part=rv.participants.find(x=>x.id===payment.participantId);if(part){part.paid=Math.max(0,Number(part.paid)-amount).toFixed(2);part.outstanding=Math.max(0,10-Number(part.paid)).toFixed(2);}
    result={id:'refund'+refunds.length,paymentId:id,clubId:club.id,amount:amount.toFixed(2),method:payment.method,createdAt:new Date().toISOString(),reason:body.reason};refunds.push(result);
  } else if(p.endsWith('/admin/members'))result=members;
  else if(p.includes('/members/search'))result=members;
  else if(p.endsWith('/packages/templates'))result=[{id:'package',name:'Carnet 10 parties',price:'90.00',kind:'ENTRIES',entriesCount:10,validityDays:180,isActive:true,sportKeys:['padel']}];
  else if(p.endsWith('/subscription-plans'))result=[{id:'season',name:'Saison au prorata',periodPrice:'190.00',priceNow:'175.97',periodMonths:12,billingMode:'ONE_OFF',counterSellable:true,isActive:true,fixedEndAt:'2027-08-31T22:00:00Z',sportKeys:['padel']}];
  else if(p.includes('/members/')&&p.endsWith('/subscriptions')&&req.method()==='POST')result={payment:addPayment({...body,amount:175.97},false),subscription:{id:'sub'}};
  else if(p.includes('/members/')&&p.endsWith('/packages')&&req.method()==='POST')result={payment:addPayment({...body,amount:90},false),package:{id:'pkg'}};
  else if(p.endsWith('/cash-session/history'))result={items:events.slice().reverse(),nextCursor:null};
  else if(p.endsWith('/cash-session')){
    if(failedDay){failedDay=false;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Service indisponible'})});}
    result=getDay(u.searchParams.get('date')||today);
  } else if(p.endsWith('/cash-session/open')){Object.assign(day,{open:true,openingFloatCents:body.openingFloatCents,version:day.version+1});result=getDay();}
  else if(p.endsWith('/cash-session/close')){Object.assign(day,getDay(),{closed:true,open:false,countedCents:body.countedCashCents,note:body.note,closedAt:new Date().toISOString(),version:day.version+1});day.varianceCents=day.countedCents-day.expectedCents;events.push({...day,id:String(events.length+1),kind:'CLOSE',operatorName:'Camille Test',occurredAt:day.closedAt});result=getDay();}
  else if(p.endsWith('/cash-session/reopen')){events.push({...day,id:String(events.length+1),kind:'REOPEN',operatorName:'Camille Test',occurredAt:new Date().toISOString(),note:body.note});Object.assign(day,{closed:false,open:true,closedAt:null,countedCents:null,varianceCents:null,note:null,version:day.version+1});result=getDay();}
  else if(p.endsWith('/accounting/summary'))result={byDay:[{date:today,net:getCaisse().collected}]};
  else if(p.endsWith('/caisse'))result=getCaisse();
  else if(p.endsWith('/caisse/vouchers/page'))result={items:Array.from({length:u.searchParams.has('cursor')?1:20},(_,i)=>({...payments[0],id:'voucher'+i,method:'VOUCHER',amount:'10.00',payerName:'Ticket test '+i,voucherRef:'CE-'+i})),nextCursor:u.searchParams.has('cursor')?null:'next-page'};
  else if(p.endsWith('/legal/status'))result={required:false};
  else if(p.endsWith('/unread')||p.endsWith('/unread-count'))result={count:0};
  else if(p.includes('/notifications'))result={items:[],nextCursor:null,count:0};
  if(p.includes('/stream'))return route.fulfill({status:200,contentType:'text/event-stream',body:': fixture\n\n'});
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const go=async route=>{await page.goto(base+route,{waitUntil:'networkidle',timeout:120000});};
 const shot=async name=>{
   if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error('Horizontal overflow '+name);
   await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});
 };
 try {
 if(manual){
   await go('/admin/encaissement?periode=jour');
   await expect(page.locator('[data-cash-ui=common]')).toBeVisible({timeout:60000});
   console.log('DÉMO CAISSE : navigateur prêt. Données fictives, API simulée, aucun paiement réel.');
   console.log('Utilisez cette fenêtre : Encaisser, Vendre, Journée et Planning. Fermez le navigateur pour terminer. Relancez la commande pour repartir de zéro.');
   await new Promise(resolve=>browser.once('disconnected',resolve));
   return;
 }
 await go('/admin/encaissement?periode=jour');
 await expect(page.locator('[data-cash-ui=common]')).toBeVisible({timeout:60000});
 await page.getByRole('button',{name:'Modifier le montant',exact:true}).click();
 await page.getByLabel('Montant à encaisser').fill('5');
 await page.getByRole('button',{name:'Espèces',exact:true}).evaluate(el=>{el.click();el.click();});
 await expect.poll(()=>paymentPosts).toBe(1);
 await expect(page.locator('[data-cash-ui=common]').getByText('Reçu', {exact:true})).toBeVisible();
 await expect.poll(()=>rv.paidAmount).toBe('5.00');
 console.log('Partial payment and double click passed');
 for(const width of [1440,1024,768]){
  await page.setViewportSize({width,height:1050});
  if(width===768 && !await page.locator('[data-cash-ui=common]').isVisible())await page.getByTestId('cx-queue').getByRole('button').filter({hasText:'Alice'}).first().click();
  await expect(page.locator('[data-cash-ui=common]')).toBeVisible();
  await shot('encaisser-'+width);
 }
 await page.setViewportSize({width:1440,height:1050});
 failedPayment=true;
 await page.getByRole('button',{name:'Espèces',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Connexion perdue'})).toBeVisible();
 await page.getByRole('button',{name:'Actualiser les règlements'}).click();
 await page.getByRole('button',{name:'Historique, reçus et options'}).click();
 await expect(page.getByRole('button',{name:/Reçu/}).first()).toBeVisible();
 await page.getByRole('button',{name:/Reçu/}).first().click();
 await expect(page.getByRole('button',{name:'Imprimer',exact:true})).toBeVisible();
 console.log('Network error and receipt passed');
 await go('/admin/planning');
 await page.getByText('Alice Test',{exact:false}).first().click();
 await expect(page.locator('[data-cash-ui=common]')).toBeVisible();
 await page.locator('[data-cash-ui=common]').getByRole('button',{name:'Espèces',exact:true}).click();
 await expect.poll(()=>rv.paidAmount).toBe('10.00');
 await expect(page.locator('[data-cash-ui=common]')).toBeVisible();
 await shot('planning');
 console.log('Planning payment stays on reservation');
 await go('/admin/journee');
 await expect(page.getByRole('heading',{name:'Journée',exact:true})).toBeVisible();
 await expect(page.getByText('Alice Test · Terrain 1').first()).toBeVisible();
 await page.getByLabel('Fond de caisse',{exact:true}).fill('50');
 await page.getByRole('button',{name:'Ouvrir la journée',exact:true}).click();
 await page.getByLabel('Espèces comptées',{exact:true}).fill('59');
 await page.getByRole('button',{name:'Clôturer la journée',exact:true}).click();
 await expect(page.getByText('Caisse close')).toBeVisible();
 await page.getByRole('button',{name:'Historique des clôtures et réouvertures'}).click();
 await expect(page.getByRole('region',{name:'Historique des signatures'})).toContainText('Camille Test');
 for(const width of [1440,1024,768]){await page.setViewportSize({width,height:1050});await shot('journee-'+width);}
 // Refund and collect again after signing: the journal moves, the signature stays frozen.
 await page.setViewportSize({width:1024,height:1050});
 await go('/admin/planning');
 await page.getByText('Alice Test',{exact:false}).first().click();
 const register=page.locator('[data-cash-ui=common]');
 await register.getByRole('button',{name:'annuler',exact:true}).click();
 await expect.poll(()=>rv.paidAmount).toBe('0.00');
 await expect.poll(()=>refunds.length).toBe(2);
 await expect(register.getByRole('button',{name:'Espèces',exact:true})).toBeEnabled();
 for(const tile of await register.getByRole('checkbox').all())if(await tile.getAttribute('aria-checked')==='true')await tile.click();
 for(const name of ['Alice Test','Boris Test']){
   const tile=register.getByRole('checkbox',{name,exact:true});await tile.focus();await page.keyboard.press('Space');await expect(tile).toHaveAttribute('aria-checked','true');
 }
 await register.getByRole('button',{name:'Espèces',exact:true}).click();
 await expect.poll(()=>rv.paidAmount).toBe('20.00');
 await expect(register).toBeVisible();
 await go('/admin/journee');
 await expect(page.getByText('Caisse close')).toBeVisible();
 await expect(page.getByRole('region',{name:'Remboursements du jour'})).toContainText('Annulation au comptoir');
 if(day.expectedCents!==6000||day.countedCents!==5900)throw Error('Signature changed after later operations');
 console.log('Refund, keyboard multi-selection and operations after closure passed');
 await page.getByLabel('Note de réouverture').fill('Recomptage fictif');
 await page.getByRole('button',{name:'Rouvrir la journée',exact:true}).click();
 await expect(page.getByLabel('Espèces comptées')).toHaveValue('');
 console.log('Day journal, closure, history and reopening passed');
 failedDay=true;await go('/admin/journee');
 await expect(page.getByRole('alert').filter({hasText:'Service indisponible'})).toBeVisible();
 await page.getByRole('button',{name:'Réessayer',exact:true}).click();
 await expect(page.getByLabel('Espèces comptées')).toBeVisible();
 await go('/admin/ventes');
 await expect(page.getByRole('heading',{name:'Vendre',exact:true})).toBeVisible();
 for(const width of [1920,1440,1024,768]){
   await page.setViewportSize({width,height:1050});
   const workspace=page.locator('[data-cash-workspace=sales]');
   await expect(workspace).toBeVisible();
   if((await workspace.boundingBox()).width>1041)throw Error('Sales workspace exceeds readable width');
   if(width>=1024){
     await expect(page.getByRole('link',{name:'Caisse',exact:true})).toHaveAttribute('aria-current','page');
     await expect(page.getByRole('link',{name:'Ventes & journée',exact:true})).toHaveCount(0);
   }
   await shot('vendre-'+width);
 }
 await page.getByRole('searchbox').fill('Saison');
 await page.getByRole('button',{name:/Saison au prorata/}).click();
 await expect(page.getByText(/À régler aujourd’hui/)).toContainText('175,97');
 await expect(page.getByRole('button',{name:'Carte cadeau',exact:true})).toBeVisible();
 await page.getByText('Cliquez pour voir les membres, ou tapez un nom…',{exact:true}).click();
 await page.getByText('Alice Test',{exact:true}).last().click();
 await page.getByRole('button',{name:'Carte cadeau',exact:true}).click();
 await page.getByRole('button',{name:/Encaisser 175,97/}).click();
 await expect.poll(()=>payments.some(p=>p.note==='Carte cadeau'&&p.amount==='175.97')).toBe(true);
 console.log('Prorated sale with custom payment method passed');
 await go('/admin/caisse/tickets');
 await expect(page.getByRole('button',{name:'Marquer remboursé'})).toHaveCount(20);
 await page.getByRole('button',{name:'Suivant',exact:true}).click();
 await expect(page.getByRole('button',{name:'Marquer remboursé'})).toHaveCount(1);
 console.log('Voucher pagination passed');
 for(const flag of ['common','sales','day']){
   club.cashUi[flag]=false;
   await go(flag==='common'?'/admin/encaissement?periode=jour':flag==='sales'?'/admin/ventes':'/admin/journee');
   if(flag==='common'){
    if(!await page.locator('[data-cash-ui=legacy]').isVisible())await page.getByTestId('cx-queue').getByRole('button').filter({hasText:'Alice'}).first().click();
    await expect(page.locator('[data-cash-ui=legacy]')).toBeVisible();
   } else await expect(page.getByRole('heading',{name:'Ventes & journée',exact:true})).toBeVisible();
   club.cashUi[flag]=true;
 }
 if(errors.length)throw Error('Browser errors: '+errors.join(' | '));
 if(fs.existsSync(path.join(output,'failure.png')))fs.unlinkSync(path.join(output,'failure.png'));
 console.log(JSON.stringify({result:'passed',viewports:[768,1024,1440],salesViewports:[768,1024,1440,1920],paymentCount:payments.length,refundCount:refunds.length,rollback:['common','sales','day'],output}));
 }catch(e){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});console.error((await page.locator('body').innerText()).slice(-6500));throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
