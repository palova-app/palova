const {chromium,expect}=require('@playwright/test');
const path=require('node:path'),os=require('node:os');
const base=process.env.PALOVA_UI_TEST_URL || 'http://demo.localhost:3005';
const now=Date.now(), start=new Date(now+2*86400000).toISOString(), end=new Date(now+2*86400000+3600000).toISOString();
const policy={enabled:true,automaticEnabled:true,minNoticeHours:3,offerMinutes:5,priorityMinutes:20,lastMinuteHours:2};
const club={id:'club-ui',slug:'demo',name:'Maison Padel',address:'Club de démonstration',timezone:'Europe/Paris',
 accentColor:'#086c65',backgroundTint:'neutral',defaultThemeMode:'light',status:'ACTIVE',sitePublished:true,
 memberBookingDays:14,publicBookingDays:7,cancellationCutoffHours:24,refundOnCancelWithinCutoff:true,
 requireOnlinePayment:false,requireCardFingerprint:false,levelSystemEnabled:false,
 clubSports:[{id:'cs',durationsMin:[60,90],sport:{key:'padel',name:'Padel',defaultDurationsMin:[60,90]},resources:[{id:'court-ui',name:'Terrain 1'}]}]};
const request={id:'req-ui',matchId:null,sportKey:'padel',resourceIds:[],startTime:start,endTime:end,status:'WAITING',
 automaticUntil:new Date(now+2*86400000-3*3600000).toISOString(),maxPriceCents:4800,offerExpiresAt:null,lastError:null,createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString(),resourceNames:[]};
let created=null, savedPolicy=null;
(async()=>{
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext();
 await context.addCookies([{name:'pv_session',value:'ui-fixture',url:base,httpOnly:true},{name:'pv_auth',value:'1',url:base}]);
 await context.route('**/api/**',async route=>{
  const p=new URL(route.request().url()).pathname;
  let data=[];
  if(p==='/api/clubs/demo') data=club;
  else if(p==='/api/me/clubs') data=[{clubId:club.id,role:'ADMIN',club}];
  else if(p==='/api/clubs/club-ui/admin/waitlist') data={canConfigure:true,policy,serverNow:new Date().toISOString(),requests:[{...request,user:{firstName:'Camille',lastName:'Martin'}}]};
  else if(p==='/api/clubs/club-ui/admin/waitlist/policy'){savedPolicy=route.request().postDataJSON();data=savedPolicy;}
  else if(p==='/api/clubs/demo/waitlist') {
   if(route.request().method()==='POST'){created=route.request().postDataJSON();data={...request,id:'created'};}
   else data={serverNow:new Date().toISOString(),policy,automaticAvailable:true,resources:[{id:'court-ui',name:'Terrain 1',sportKey:'padel',sportName:'Padel',durations:[60,90]}],requests:[request,{...request,id:'offer-ui',status:'OFFERED',automaticUntil:null,offerExpiresAt:new Date(now+240000).toISOString(),offeredResourceName:'Terrain 2',heldReservation:{id:'held',status:'PENDING',totalPrice:'48'}}]};
  } else if(p.endsWith('/profile')) data={id:'user-ui',firstName:'Camille',lastName:'Martin',email:'synthetic@example.invalid'};
  else if(p.endsWith('/unread-count')||p.endsWith('/unread')) data={count:0};
  else if(p.includes('/notifications')&&!p.includes('/settings')) data={items:[],nextCursor:null,count:0};
  else if(p.endsWith('/card-status')) data={hasCardOnFile:false};
  else if(p.endsWith('/rating')||p.endsWith('/quota')) data=null;
  else if(p.endsWith('/legal/status')) data={required:false};
  if(p.includes('/stream')) return route.fulfill({status:200,contentType:'text/event-stream',body:': fixture\n\n'});
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 const page=await context.newPage(); const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/me/demandes',{waitUntil:'networkidle',timeout:120000});
 await expect(page.getByRole('heading',{name:/Votre prochaine partie/})).toBeVisible({timeout:60000});
 if(await page.getByRole('button',{name:'Refuser',exact:true}).isVisible()) await page.getByRole('button',{name:'Refuser',exact:true}).click();
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:1000});
  await expect(page.getByText('Une priorité pour vous')).toBeVisible();
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)) throw Error('Horizontal overflow '+width);
  await page.screenshot({path:path.join(os.tmpdir(),'palova-demandes-integrated-'+width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'Nouvelle demande',exact:true}).click();
 await page.getByRole('button',{name:/Attendre un terrain/}).click();
 await expect(page.getByRole('radio',{name:/Je confirme moi-même/})).toBeChecked();
 const checkCentered = async () => {
  const dialog=page.getByRole('dialog',{name:'Rejoindre une liste d’attente'});
  const box=await dialog.boundingBox(); const size=page.viewportSize();
  if(!box || Math.abs(box.x+box.width/2-size.width/2)>2 || Math.abs(box.y+box.height/2-size.height/2)>2)throw Error('Dialog is not centered');
  if(box.y<15 || box.x<15 || box.y+box.height>size.height-15)throw Error('Dialog exceeds viewport margins');
 };
 await checkCentered();
 await expect(page.getByRole('checkbox')).not.toBeVisible();
 await page.getByRole('group',{name:'Choisir une date',exact:true}).getByRole('button',{name:new RegExp(' '+Number(start.slice(8,10))+'$')}).first().click();
 await page.getByRole('radio',{name:/Réserver automatiquement/}).check();
 await page.getByLabel('Budget total maximum').fill('48');
 await expect(page.getByRole('button',{name:'Autoriser et rejoindre'})).toBeDisabled();
 await page.getByRole('checkbox').check();
 await expect(page.getByRole('button',{name:'Autoriser et rejoindre'})).toBeEnabled();
 await page.getByRole('combobox',{name:/^Durée/}).selectOption('90');
 await expect(page.getByRole('checkbox')).not.toBeChecked();
 await page.getByRole('checkbox').check();
 await page.screenshot({path:path.join(os.tmpdir(),'palova-demandes-integrated-consent.png'),fullPage:true});
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  const dialog=page.getByRole('dialog',{name:'Rejoindre une liste d’attente'});
  await expect(dialog).toBeVisible();
  if(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+1))throw Error('Dialog horizontal overflow '+width);
  await checkCentered();
  await page.screenshot({path:path.join(os.tmpdir(),'palova-demandes-popup-'+width+'.png')});
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'Autoriser et rejoindre'}).click();
 await expect(page.getByRole('status').filter({hasText:'Votre demande est enregistrée'})).toBeVisible();
 if(created?.consent!==true||created.maxPriceCents!==4800||created.automaticNoticeHours!==3) throw Error('Invalid consent payload');
 await page.getByRole('button',{name:'Changer de thème'}).click();
 await page.screenshot({path:path.join(os.tmpdir(),'palova-demandes-integrated-dark.png'),fullPage:true});
 await page.goto(base+'/admin/demandes',{waitUntil:'networkidle'});
 await expect(page.getByRole('heading',{name:'Chaque créneau compte.'})).toBeVisible();
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:1000});
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)) throw Error('Admin horizontal overflow '+width);
  await page.screenshot({path:path.join(os.tmpdir(),'palova-demandes-admin-'+width+'.png'),fullPage:true});
 }
 await page.getByRole('combobox',{name:/Arrêt de l’automatique/}).selectOption('6');
 await page.getByRole('button',{name:'Enregistrer les règles'}).click();
 await expect(page.getByRole('status').filter({hasText:'Les règles des listes'})).toBeVisible();
 if(savedPolicy?.minNoticeHours!==6)throw Error('Policy not submitted');
 console.log(JSON.stringify({widths:[1440,390,320],consentReset:true,creationPayload:true,adminPolicy:true,pageErrors:errors,screenshots:os.tmpdir()}));
 await browser.close();
 if(errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1);});
