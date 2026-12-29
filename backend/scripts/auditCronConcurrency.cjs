/** Real PostgreSQL and isolated Redis; never use a shared database or Redis instance. */
const assert = require('node:assert/strict');
const { fork, execFileSync } = require('node:child_process');
const path = require('node:path');
const { Client } = require('pg');
const Redis = require('ioredis');
process.env.TS_NODE_PROJECT = path.resolve(__dirname, '../tsconfig.json');
require('dotenv').config({ quiet: true });
const url = new URL(process.env.DATABASE_URL || '');
assert(['localhost', '127.0.0.1'].includes(url.hostname), 'Local DB only');
assert(/_(int|test|ci)$/.test(url.pathname), 'Isolated test DB only');
const name = 'palova-cron-audit-' + process.pid;
const port = 16389;
const redisOptions = { host:'127.0.0.1',port,enableOfflineQueue:false,lazyConnect:true,retryStrategy:null,connectTimeout:1000,maxRetriesPerRequest:0 };
const client = () => new Client({connectionString:process.env.DATABASE_URL});
const pause = ms => new Promise(r => setTimeout(r,ms));
async function worker() {
  require('ts-node/register/transpile-only');
  const { withCronLock } = require('../src/jobs/cronLock');
  const { prisma } = require('../src/db/prisma');
  process.send('ready');
  process.once('message',async ({ key, fail }) => {
    const redis = new Redis(redisOptions);redis.on('error',()=>{});
    let redisUp=false;try { await redis.connect();redisUp=await redis.ping()==='PONG'; } catch {} finally {redis.disconnect();}
    try {
      await withCronLock(key,3600,async()=>{
        if (process.env.AUDIT_REAL_BILLING === '1') {
          const { PlatformBillingService } = require('../src/services/platformBilling/platformBilling.service');
          await new PlatformBillingService().runMonthlyEvaluation(new Date());
        }
        await prisma.$executeRaw`INSERT INTO audit_cron_effects (job, cents) VALUES (${key}, 1000)`;
        await pause(100);
        if(fail)throw Error('AUDIT_PARTIAL_EFFECT');
      });
      process.send({done:true,redisUp});
    } finally { await prisma.$disconnect();process.disconnect(); }
  });
}
async function main() {
  const db=client();await db.connect();
  let running=false, stripe, subscription, clubId, prisma, price;
  const redisStop=()=>execFileSync('docker',['stop',name],{stdio:'pipe'});
  try {
  await db.query('CREATE TABLE IF NOT EXISTS audit_cron_effects (job text NOT NULL, cents integer NOT NULL)');
  const run='audit:'+Date.now();const evidence=[];
  if(process.env.AUDIT_REAL_BILLING==='1') {
    assert(process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'),'Stripe TEST key required');
    require('ts-node/register/transpile-only');prisma=require('../src/db/prisma').prisma;
    assert.equal(await prisma.club.count(),0,'Real billing audit requires an empty isolated database');
    stripe=new (require('stripe'))(process.env.STRIPE_SECRET_KEY,{apiVersion:'2026-05-27.dahlia',timeout:15000,maxNetworkRetries:0});
    const customer=await stripe.customers.create({name:run,metadata:{audit:run}});
    price=await stripe.prices.create({currency:'eur',unit_amount:1000,recurring:{interval:'month'},product_data:{name:run},metadata:{audit:run}});
    subscription=await stripe.subscriptions.create({customer:customer.id,items:[{price:price.id}],trial_period_days:7,metadata:{audit:run}});
    assert.equal(subscription.livemode,false);
    const club=await prisma.club.create({data:{name:run,slug:run.replaceAll(':','-'),address:'Local audit only',status:'ACTIVE',billingExempt:false}});clubId=club.id;
    await prisma.platformSubscription.create({data:{clubId,stripeSubscriptionId:subscription.id,status:subscription.status,tier:1,interval:'month'}});
  }
  const resetBilling=async()=>{if(!stripe)return;await stripe.subscriptions.update(subscription.id,{cancel_at_period_end:false});await prisma.platformSubscription.update({where:{clubId},data:{cancelAtPeriodEnd:false}});};
  const redisRun=()=>execFileSync('docker',['run','--rm','-d','--name',name,'-p',port+':6379','redis:7-alpine'],{stdio:'pipe'});
  const batch=async (label,key,expectRedis,fail=false,effects=1,envOverride={})=>{
    const workers=Array.from({length:4},()=>fork(__filename,['worker'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,NODE_ENV:'test',TS_NODE_TRANSPILE_ONLY:'true',...envOverride},stdio:['ignore','ignore','pipe','ipc']}));
    let ready=0;
    const done=workers.map(w=>new Promise((resolve,reject)=>{
      let completed=false;
      const timer=setTimeout(()=>{w.kill();reject(Error('Worker timeout'));},45000);
      w.on('message',m=>{if(m==='ready'){ready++;if(ready===workers.length)for(const worker of workers)worker.send({key,fail});}else if(m.done){completed=true;clearTimeout(timer);resolve(m);}});
      w.on('error',reject);w.on('exit',code=>{if(code&&!completed){clearTimeout(timer);reject(Error('Worker failed '+code));}});
    }));
    const results=await Promise.all(done);assert(results.every(r=>r.redisUp===expectRedis),label+': actual Redis state');
    const result=await db.query('SELECT count(*)::int AS effects, coalesce(sum(cents),0)::int AS cents FROM audit_cron_effects WHERE job=$1',[key]);
    assert.deepEqual(result.rows[0],{effects,cents:effects*1000});
    evidence.push({label,workers:4,redisUp:expectRedis,...result.rows[0]});console.log(JSON.stringify(evidence.at(-1)));
  };
    redisRun();running=true;await pause(800);
    await batch('healthy',run+':healthy',true);
    redisStop();running=false;
    await resetBilling();
    await batch('outage',run+':outage',false);
    await resetBilling();
    await batch('partial failure then retry',run+':partial',false,true);
    await batch('partial failure replay blocked',run+':partial',false);
    redisRun();running=true;await pause(800);
    await batch('Redis restart preserves occurrence',run+':outage',true);
    // Expiry is decided by the DB clock, not by worker clocks.
    await db.query("INSERT INTO cron_locks (name,owner,expires_at) VALUES ($1,'expired',clock_timestamp()-interval '1 second')",[run+':expiry']);
    await batch('new occurrence',run+':expiry',true);
    const unavailable=new URL(process.env.DATABASE_URL);unavailable.port='55439';
    await batch('database outage blocks all effects',run+':db-down',true,false,0,{DATABASE_URL:unavailable.toString()});
    await batch('database recovery resumes safely',run+':db-down',true);
    if(stripe){
      assert.equal((await stripe.subscriptions.retrieve(subscription.id)).cancel_at_period_end,true);
      assert.equal((await prisma.platformSubscription.findUniqueOrThrow({where:{clubId}})).cancelAtPeriodEnd,true);
      console.log('REAL_SANDBOX_BILLING_AND_DB_COHERENT '+subscription.id);
    }
    console.log('CRON_CONCURRENCY_AUDIT_OK');
  } finally {
    try {
      if(running)redisStop();
      if(stripe&&subscription)await stripe.subscriptions.cancel(subscription.id);
      if(stripe&&price)await stripe.products.update(price.product,{active:false});
    } finally {if(prisma)await prisma.$disconnect();await db.end();}
  }
}
if(process.argv[2]==='worker')worker().catch(()=>{process.exitCode=1;});
else main().catch(e=>{console.error(e.message);process.exitCode=1;});
