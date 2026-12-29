/* Run only against a fresh, explicitly named local verification database.
 * DATABASE_URL=.../palova_waitlist_verif_* REDIS_URL=redis://127.0.0.1:6379/15
 * node -r ts-node/register/transpile-only scripts/verifyWaitlistLocal.cjs
 * Emails, push notifications and Stripe are replaced before services load.
 */
const assert = require('node:assert/strict');
const url = new URL(process.env.DATABASE_URL || 'http://invalid');
if (!['127.0.0.1','localhost'].includes(url.hostname) || !/^\/palova_waitlist_verif_\d+$/.test(url.pathname)) throw Error('Dedicated local verification database required');
if (process.env.REDIS_URL !== 'redis://127.0.0.1:6379/15') throw Error('Dedicated local Redis database required');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'waitlist-local-verification-only';
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
const sent = [];
const stub = (path, exports) => { require.cache[require.resolve(path)] = { id: require.resolve(path), filename: require.resolve(path), loaded: true, exports }; };
stub('../src/email/mailer', {sendMail: async () => { throw Error('Unexpected mail call'); }});
stub('../src/services/notification/dispatcher', {dispatch: async input => sent.push(input)});
stub('../src/db/stripe', {stripe: new Proxy({}, {get: () => { throw Error('Stripe is forbidden in this verification'); }})});
const notifications = require('../src/email/notifications');
for (const key of Object.keys(notifications)) if (key.startsWith('notify')) notifications[key] = async () => {};
const {prisma} = require('../src/db/prisma');
const {redis} = require('../src/redis/client');
const {waitlistService: svc} = require('../src/services/waitlist/waitlist.service');
const {ReservationService} = require('../src/services/reservation/reservation.service');
const {OpenMatchService} = require('../src/services/match/openMatch.service');
const {DateTime} = require('luxon');
const booking = new ReservationService();
const basePolicy = {enabled:true, automaticEnabled:false,minNoticeHours:3,offerMinutes:5,priorityMinutes:20,lastMinuteHours:2};
let checks = 0;
async function check(name, fn) { await fn(); checks++; console.log('PASS ' + name); }
async function run() {
  await redis.connect();
  await check('Additive migration SQL and consent constraint on an isolated transactional schema', async()=>{
    const {Client}=require('pg');
    const client=new Client({connectionString:process.env.DATABASE_URL});
    await client.connect();
    try {
      await client.query('BEGIN; CREATE SCHEMA waitlist_migration_verification; SET LOCAL search_path TO waitlist_migration_verification; CREATE TABLE clubs (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY); CREATE TABLE reservations (id TEXT PRIMARY KEY);');
      await client.query(require('node:fs').readFileSync(require('node:path').join(__dirname,'../prisma/migrations/20261015180000_waitlist_requests/migration.sql'),'utf8'));
      await client.query("INSERT INTO clubs VALUES ('club'); INSERT INTO users VALUES ('user'); SAVEPOINT consent_check;");
      await assert.rejects(client.query("INSERT INTO waitlist_requests (id,club_id,user_id,sport_key,start_time,end_time,automatic_until,consent_at,updated_at) VALUES ('bad','club','user','padel',NOW(),NOW()+INTERVAL '1 hour',NOW(),NOW(),NOW())"),e=>e.code==='23514');
      await client.query('ROLLBACK TO SAVEPOINT consent_check');
    } finally { await client.query('ROLLBACK'); await client.end(); }
  });
  const sport = await prisma.sport.upsert({where:{key:'padel'},update:{},create:{key:'padel',name:'Padel',defaultDurationsMin:[60],published:true}});
  const suffix = Date.now().toString();
  const club = await prisma.club.create({data:{slug:'waitlist-verif-'+suffix,name:'Verification only',address:'Local synthetic fixture',timezone:'Europe/Paris',waitlistPolicy:basePolicy,weeklyHours:Object.fromEntries([1,2,3,4,5,6,7].map(d=>[d,{open:'00:00',close:'24:00'}]))}});
  const cs = await prisma.clubSport.create({data:{clubId:club.id,sportId:sport.id,durationsMin:[60],slotStepMin:30}});
  const resource = await prisma.resource.create({data:{clubId:club.id,clubSportId:cs.id,name:'Synthetic court',price:40,attributes:{format:'double'}}});
  const users=[];
  for(let i=0;i<8;i++) {
    const user=await prisma.user.create({data:{email:'waitlist-'+suffix+'-'+i+'@example.invalid',password:'not-a-login-hash',firstName:'Synthetic',lastName:String(i)}});
    await prisma.clubMembership.create({data:{clubId:club.id,userId:user.id}});
    users.push(user);
  }
  const start = DateTime.now().setZone(club.timezone).plus({days:2}).startOf('day').plus({hours:10}).toJSDate();
  const at = hours => new Date(start.getTime()+hours*3600000);
  const input = hours => ({sportKey:'padel',startTime:at(hours).toISOString(),endTime:at(hours+1).toISOString(),resourceIds:[resource.id]});
  const fetch = id => prisma.waitlistRequest.findUniqueOrThrow({where:{id},include:{heldReservation:true}});
  let first,second;
  await check('FIFO: one priority for two candidates; concurrent workers do not duplicate it',async()=>{
    first=await svc.create(club.slug,users[0].id,input(0));
    second=await svc.create(club.slug,users[1].id,input(0));
    await Promise.all([svc.processClub(club.id),svc.processClub(club.id)]);
    assert.equal((await fetch(first.id)).status,'OFFERED');
    assert.equal((await fetch(second.id)).status,'WAITING');
    assert.equal(await prisma.reservation.count({where:{resourceId:resource.id,startTime:at(0),status:'PENDING'}}),1);
    await assert.rejects(booking.holdSlot({resourceId:resource.id,userId:users[2].id,startTime:at(0),endTime:at(1)}),/SLOT_ALREADY_HELD|SLOT_NOT_AVAILABLE/);
  });
  await check('Withdrawal frees the hold and advances the next candidate without resetting the total budget',async()=>{
    const before=await prisma.waitlistOpportunity.findUniqueOrThrow({where:{key:(await fetch(first.id)).opportunityKey}});
    await svc.withdraw(club.slug,users[0].id,first.id);
    const current=await fetch(second.id);
    assert.equal(current.status,'OFFERED');
    assert.equal((await fetch(first.id)).heldReservation.status,'CANCELLED');
    assert.equal((await prisma.waitlistOpportunity.findUniqueOrThrow({where:{key:current.opportunityKey}})).priorityUntil.getTime(),before.priorityUntil.getTime());
    await booking.confirmReservation(current.heldReservation.id,users[1].id);
    assert.equal((await fetch(second.id)).status,'CONFIRMED');
  });
  await check('Automatic booking requires current consent; explicit consent succeeds with payment at the club',async()=>{
    await svc.savePolicy(club.id,{...basePolicy,automaticEnabled:true});
    const automatic=await svc.create(club.slug,users[2].id,{...input(2),automaticNoticeHours:3,maxPriceCents:4000,consent:true});
    assert.equal((await fetch(automatic.id)).status,'CONFIRMED');
    await assert.rejects(svc.create(club.slug,users[3].id,{...input(4),automaticNoticeHours:3,maxPriceCents:4000,consent:false}),/WAITLIST_INVALID/);
  });
  await check('Revocation is checked at the actual automatic confirmation',async()=>{
    const req=await svc.create(club.slug,users[3].id,input(4));
    await prisma.waitlistRequest.update({where:{id:req.id},data:{automaticUntil:new Date(start.getTime()-3*3600000),consentAt:new Date(),maxPriceCents:4000}});
    await svc.manual(club.slug,users[3].id,req.id);
    await assert.rejects(booking.confirmReservation((await fetch(req.id)).heldReservation.id,users[3].id,{waitlistAutomatic:true}),/WAITLIST_AUTOMATIC_EXPIRED/);
    assert.equal((await fetch(req.id)).heldReservation.status,'PENDING');
    await svc.withdraw(club.slug,users[3].id,req.id);
  });
  await check('Last minute availability never holds a court automatically',async()=>{
    const near=DateTime.now().setZone(club.timezone).plus({hours:1}).startOf('hour').plus({minutes:30});
    const req=await svc.create(club.slug,users[4].id,{sportKey:'padel',startTime:near.toISO(),endTime:near.plus({hours:1}).toISO(),resourceIds:[resource.id]});
    assert.equal(req.status,'AVAILABLE');
    assert.equal((await fetch(req.id)).heldReservation,null);
    await assert.rejects(svc.create(club.slug,users[5].id,{sportKey:'padel',startTime:near.toISO(),endTime:near.plus({hours:1}).toISO(),resourceIds:[resource.id],automaticNoticeHours:3,maxPriceCents:4000,consent:true}),/WAITLIST_AUTOMATIC_EXPIRED/);
  });
  await check('Expired total priority budget leaves the slot available to everyone',async()=>{
    const key='slot:'+resource.id+':'+at(6).toISOString()+':'+at(7).toISOString();
    await prisma.waitlistOpportunity.create({data:{key,clubId:club.id,priorityUntil:new Date(Date.now()-1000)}});
    const req=await svc.create(club.slug,users[5].id,input(6));
    assert.equal(req.status,'AVAILABLE');
    assert.equal((await fetch(req.id)).heldReservation,null);
  });
  await check('Confirmation versus withdrawal is atomic',async()=>{
    const req=await svc.create(club.slug,users[6].id,input(8));
    const held=(await fetch(req.id)).heldReservation;
    await Promise.allSettled([booking.confirmReservation(held.id,users[6].id),svc.withdraw(club.slug,users[6].id,req.id)]);
    const final=await fetch(req.id);
    assert.ok(['CONFIRMED','CANCELLED'].includes(final.status));
    assert.equal(final.heldReservation.status,final.status);
  });
  await check('Budget overrun cannot trigger automatic booking',async()=>{
    const req=await svc.create(club.slug,users[7].id,{...input(10),automaticNoticeHours:3,maxPriceCents:3999,consent:true});
    assert.notEqual((await fetch(req.id)).status,'CONFIRMED');
    assert.equal((await fetch(req.id)).heldReservation,null);
  });
  await check('A match place is reserved only for its candidate, then consumed by the normal join flow',async()=>{
    const match=await prisma.reservation.create({data:{resourceId:resource.id,userId:users[0].id,startTime:at(14),endTime:at(15),totalPrice:40,status:'CONFIRMED',visibility:'PUBLIC',participants:{create:[0,1,2].map(i=>({userId:users[i].id,share:10}))}}});
    const req=await svc.create(club.slug,users[3].id,{matchId:match.id});
    assert.equal(req.status,'OFFERED');
    const matches=new OpenMatchService();
    await assert.rejects(matches.joinOpenMatch(club.slug,match.id,users[4].id),/WAITLIST_PRIORITY_RESERVED/);
    await matches.joinOpenMatch(club.slug,match.id,users[3].id);
    assert.equal((await fetch(req.id)).status,'CONFIRMED');
    assert.equal(await prisma.reservationParticipant.count({where:{reservationId:match.id}}),4);
  });
  await check('Expired offers release pending bookings before the next offer',async()=>{
    const req=await svc.create(club.slug,users[4].id,input(16));
    const next=await svc.create(club.slug,users[5].id,input(16));
    await prisma.waitlistRequest.update({where:{id:req.id},data:{offerExpiresAt:new Date(Date.now()-1000)}});
    await svc.processClub(club.id);
    assert.equal((await fetch(req.id)).status,'EXPIRED');
    assert.equal((await fetch(req.id)).heldReservation.status,'CANCELLED');
    assert.equal((await fetch(next.id)).status,'OFFERED');
  });
  await check('A priority in the middle of a released block preserves alerts for the free intervals',async()=>{
    const {advanceSlotWaitlists}=require('../src/services/waitlist/waitlistAlerts');
    const slots=await advanceSlotWaitlists(club.id,[{resourceId:resource.id,startTime:at(15),endTime:at(18)}]);
    assert.deepEqual(slots.map(s=>[s.startTime.toISOString(),s.endTime.toISOString()]),[[at(15).toISOString(),at(16).toISOString()],[at(17).toISOString(),at(18).toISOString()]]);
  });
  await check('A waitlist notice suppresses the duplicate slot alert for the same player',async()=>{
    await prisma.slotAlert.create({data:{clubId:club.id,userId:users[5].id,windowStart:at(6),windowEnd:at(7)}});
    const {SlotAlertService}=require('../src/services/alert/slotAlert.service');
    const recipients=await new SlotAlertService().notifyFreedSlots(club.id,[{resourceId:resource.id,startTime:at(6),endTime:at(7)}]);
    assert.deepEqual(recipients,[]);
  });
  await check('HTTP authentication, request ownership, club isolation and staff policy permissions',async()=>{
    const express=require('express'), request=require('supertest'), jwt=require('jsonwebtoken');
    const {waitlistRouter,adminWaitlistRouter}=require('../src/routes/waitlist');
    const app=express();app.use(express.json());
    app.use('/api/clubs/:slug/waitlist',waitlistRouter);app.use('/api/clubs/:clubId/admin/waitlist',adminWaitlistRouter);
    app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
    const token=u=>'Bearer '+jwt.sign({id:u.id,email:u.email},process.env.JWT_SECRET);
    const path='/api/clubs/'+club.slug+'/waitlist';
    assert.equal((await request(app).get(path)).status,401);
    assert.equal((await request(app).post(path+'/'+first.id+'/withdraw').set('Authorization',token(users[1]))).status,404);
    const list=await request(app).get(path).set('Authorization',token(users[0]));
    assert.equal(list.status,200);assert.ok(list.body.requests.every(r=>r.userId===users[0].id));
    const another=await prisma.club.create({data:{slug:'other-'+suffix,name:'Other',address:'Synthetic'}});
    assert.equal((await request(app).post('/api/clubs/'+another.slug+'/waitlist/'+first.id+'/withdraw').set('Authorization',token(users[0]))).status,404);
    await prisma.clubMember.create({data:{clubId:club.id,userId:users[0].id,role:'STAFF'}});
    const admin='/api/clubs/'+club.id+'/admin/waitlist';
    assert.equal((await request(app).get(admin).set('Authorization',token(users[0]))).body.canConfigure,false);
    assert.equal((await request(app).put(admin+'/policy').set('Authorization',token(users[0])).send(basePolicy)).status,403);
    assert.equal((await request(app).get('/api/clubs/'+another.id+'/admin/waitlist').set('Authorization',token(users[0]))).status,403);
  });
  console.log(JSON.stringify({checks,notificationsIntercepted:sent.length,clubId:club.id,database:url.pathname}));
}
run().then(async()=>{await prisma.$disconnect();await redis.quit();process.exit(0);}).catch(async e=>{console.error(e);await prisma.$disconnect();redis.disconnect();process.exit(1);});
