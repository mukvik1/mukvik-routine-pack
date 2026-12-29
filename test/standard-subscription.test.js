'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PassThrough } = require('node:stream');
const { USD_UAH_RATE } = require("../monobank");
const { createStandard, catalogFiles, interpretStatus, paidThrough } = require('../standard-subscription');

const user = { id: 'customer', email_verified_at: new Date() };
const settings = { STANDARD_SUBSCRIPTIONS_ENABLED:'true', MONOBANK_SUBSCRIPTION_TOKEN:'fake-only', PUBLIC_ORIGIN:'https://api.example.test', WEB_ORIGIN:'https://site.example.test' };
const pack = [{ fileId:'test_track_001', name:'Edit.mp3' },{ fileId:'test_video_001', name:'Lesson.mp4' },{ fileId:'test_bonus_001',name:'Bonus.mp3' }];
const packManifest = [{slug:'routine-01',files:pack.slice(0,2).map(f=>({name:f.name,key:crypto.createHash('sha256').update(f.fileId).digest('hex')}))}];
const files = { pack, ...Object.fromEntries([3,5,7,8,9,10,11,12].map(n=>['routine'+n,[{fileId:'other_routine_'+n,name:'Other.mp3'}]])) };
const reply = (res,status,data) => Object.assign(res,{status,data});
const bank = row => ({subscriptionId:row.provider_id,status:'active',amount:row.amount_kop,ccy:980,interval:'1m',startDate:new Date().toISOString(),summary:{totalPaid:0,totalFailed:0}});

function setup(adminEmail, manifest=packManifest, upgrades=false){
 const state = { row:null, tickets:new Map(), events:[], requests:[], bankData:null, invoices:[], invoiceStatus:"created" };
 const db = { release(){}, async query(sql,p=[]){
  if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK'||sql.startsWith('SELECT id FROM customers'))return {rows:[]};
  if(sql.startsWith('SELECT * FROM standard_subscriptions'))return {rows:state.row?[state.row]:[]};
  if(sql.includes('ORDER BY id LIMIT 5'))return {rows:[state.row]};
  if(sql.startsWith('SELECT id,customer_id'))return {rows:state.row?.callback_hash===p[0]?[state.row]:[]};
  if(sql.startsWith('INSERT INTO standard_subscriptions')){
   const [id,customer_id,provider_id,callback_hash,checkout_url,amount_kop,created_at,checkout_expires_at,tier,amount_usd_cents]=p;
   state.row={id,customer_id,provider_id,callback_hash,checkout_url,amount_kop,created_at,checkout_expires_at,tier,amount_usd_cents};
   return {rows:[]};
  }
  if(sql.startsWith('INSERT INTO customer_activity')){(state.notices??=[]).push(JSON.parse(p[1]));return {rowCount:1};}
  if(sql.startsWith('UPDATE standard_subscriptions SET paid_until')){
   Object.assign(state.row,{paid_until:p[1],provider_status:p[2],checked_at:new Date()});
   return {rows:[state.row]};
  }
  if(sql.startsWith('UPDATE standard_subscriptions SET cancelled_at')){
   state.row.cancelled_at=new Date();return {rows:[]};
  }
  if(sql.startsWith('SELECT s.customer_id'))return {rows:state.invoices.some(i=>i.id===p[0])?[state.row]:[]};
  if(sql.includes('FROM standard_upgrade_invoices')){
   const matches=state.invoices.filter(i=>sql.includes('period_end=$2')
    ? i.subscription_id===p[0] && +new Date(i.period_end)===+new Date(p[1]) && i.status==='created'
    : i.id===p[0] && (!sql.includes('status IN')||['created','success'].includes(i.status)));
   return {rows:matches};
  }
  if(sql.startsWith('INSERT INTO standard_upgrade_invoices')){
   const [id,subscription_id,period_end,amount_kop,invoice_id,checkout_url,amount_usd_cents]=p;
   state.invoices.push({id,subscription_id,period_end,amount_kop,invoice_id,checkout_url,amount_usd_cents,status:'created'});
   return {rows:[]};
  }
  if(sql.startsWith('UPDATE standard_upgrade_invoices')){
   state.invoices.find(i=>i.id===p[0]).status=p[1];return {rows:[]};
  }
  if(sql.startsWith('UPDATE standard_subscriptions SET ultra_until')){
   state.row.ultra_until=sql.includes('=NULL')?null:p[1];return {rows:[]};
  }
  if(sql.startsWith('UPDATE standard_subscriptions SET next_tier')){
   state.row.next_tier=p[1];state.row.cancelled_at=new Date();return {rows:[]};
  }
  if(sql.startsWith('INSERT INTO standard_download_tickets')){
   if(sql.includes("'video:library'")){
    if(!p[2]&&!(state.row?.customer_id===p[1]&&state.row.paid_until>new Date()))return {rows:[]};
    return {rows:[{expires_at:new Date(Date.now()+60000)}]};
   }
   if(!p[4]&&!(state.row?.customer_id===p[1] && state.row?.paid_until > new Date() && p[3].includes(state.row.ultra_until>new Date()?'pro':state.row.tier)))return {rowCount:0};
   state.tickets.set(p[0],{slug:p[2],admin:p[4]});return {rowCount:1};
  }
  if(sql.startsWith('DELETE FROM standard_download_tickets AS t')){
   const saved=state.tickets.get(p[0]),slug=saved?.slug;
   if(!saved?.admin&&state.row?.tier==='standard'&&!(state.row.ultra_until>new Date())&&p[1].includes(slug))return {rowCount:0};
   if(!slug||!(saved.admin&&(p[2]===adminEmail||p[3]?.includes(slug)))&&!(state.row?.paid_until>new Date()))return {rowCount:0};
   state.tickets.delete(p[0]);return {rowCount:1,rows:[{routine_slug:slug}]};
  }
  throw Error('Unexpected SQL '+sql);
 }};
 const subscription = createStandard({...settings,...(upgrades?{MONOBANK_ENABLED:"true",MONOBANK_TOKEN:"invoice-token"}:{})},{
  pool:{query:db.query,connect:async()=>db},files,packManifest:manifest,adminEmail,reply,getDriveToken:async()=> 'fake-drive',
  driveFetch:async url=>{state.events.push(url);return new Response(url.includes('video')?'video-test':'audio-test');},
  invoiceFetch:async(url,req)=>{
   assert.equal(req.headers['X-Token'],'invoice-token');
   if(req.method==='POST'){
    state.invoiceRequest=JSON.parse(req.body);
    return Response.json({invoiceId:'invoice_'+state.invoices.length,pageUrl:'https://pay.mbnk.biz/upgrade'});
   }
   const id=new URL(url).searchParams.get('invoiceId');
   const invoice=state.invoices.find(i=>i.invoice_id===id);
   return Response.json({invoiceId:id,amount:invoice.amount_kop+(state.wrongAmount?1:0),ccy:980,status:state.invoiceStatus});
  },
  fetchImpl:async (url,req)=>{
   assert.equal(req.headers['X-Token'],'fake-only');
   const path=new URL(url).pathname.split('/').at(-1), payload=req.body&&JSON.parse(req.body);
   state.requests.push({path,payload});
   if(path==='create')return Response.json({subscriptionId:'s2_test',pageUrl:'https://pay.mbnk.biz/s2_test'});
   if(path==='status')return Response.json(state.bankData||bank(state.row));
   if(path==='edit')return new Response(null,{status:200});
   throw Error('Unexpected provider call');
  }
 });
 return {state,subscription};
}

test('a documented bank status must match subscription, amount and currency; no access before first payment',()=>{
 const row={provider_id:'s2_test',amount_kop:69000,created_at:new Date()};
 assert.equal(interpretStatus(row,bank(row)).paidUntil,null);
 assert.equal(interpretStatus(row,{...bank(row),amount:1}),null);
 assert.equal(interpretStatus(row,{...bank(row),subscriptionId:'s2_other'}),null);
 assert.equal(interpretStatus(row,{...bank(row),ccy:840}),null);
 assert.equal(paidThrough('2026-01-31T12:00:00Z',1).toISOString(),'2026-02-28T12:00:00.000Z');
 assert.throws(()=>catalogFiles({...files,pack:[]},packManifest),/Invalid subscription file mapping/);
 const copies=pack.map((f,i)=>({...f,fileId:'copied_file_'+i,name:'Original Pack/'+f.name}));
 assert.equal(catalogFiles({...files,pack:copies},packManifest).get('routine-01')[0].fileId,copies[0].fileId);
 assert.throws(()=>catalogFiles({...files,pack:[...copies,{...copies[0],fileId:'different_copy_01'}]},packManifest),/Invalid subscription file mapping/);
});

test('checkout requires consent, is reused, grants access only after bank payment, and cancellation preserves paid time',async()=>{
 const {subscription:s,state}=setup();
 const denied={};await s.checkout(denied,user,false);assert.equal(denied.status,400);assert.equal(state.requests.length,0);
 const start={};await s.checkout(start,user,true);assert.equal(start.status,201);
 const {payload}=state.requests[0];
 assert.equal(payload.amount,2000*USD_UAH_RATE);assert.equal(payload.interval,'1m');
 assert.equal(state.row.amount_usd_cents,2000);
 assert.match(payload.redirectUrl,/subscription=return/);
 const retry={};await s.checkout(retry,user,true);assert.deepEqual(retry.data,start.data);
 assert.equal(state.requests.filter(x=>x.path==='create').length,1);
 const callback=payload.webHookUrls.chargeUrl.split('/').at(-1);
 await s.callback({},callback);
 const pending={};await s.ticket(pending,user,'routine-01');assert.equal(pending.status,403);
 state.bankData={...bank(state.row),summary:{totalPaid:1,totalFailed:0}};
 await s.callback({},callback);
 await s.callback({},callback);
 assert.equal(state.notices.length,1);
 assert.equal(state.notices[0].amount_kop,2000*USD_UAH_RATE);
 const paid={};await s.status(paid,user);assert.equal(paid.data.active,true);
 const cancel={};await s.cancel(cancel,user);
 assert.equal(cancel.data.cancelled,true);assert.equal(cancel.data.active,true);
 assert.deepEqual(cancel.data.paidUntil,paid.data.paidUntil);
 const video={};await s.ticket(video,user,'routine-01',true);assert.equal(video.status,200);
 assert.deepEqual(state.requests.at(-1).payload,{subscriptionId:'s2_test',action:'cancel'});
 const late={};await s.ticket(late,{id:'other'},'routine-01');assert.equal(late.status,403);
 const ticket={};await s.ticket(ticket,user,'routine-01');assert.equal(ticket.status,200);
 const response=new PassThrough(), parts=[];
 response.on('data',part=>parts.push(part));response.writeHead=(status,headers)=>Object.assign(response,{status,headers});
 const token=ticket.data.url.split('/').at(-1);
 await s.download(response,token);
 const zip=Buffer.concat(parts);
 assert.equal(response.status,200);assert.equal(response.headers['Content-Type'],'application/zip');
 assert.match(response.headers['Content-Disposition'],/Who%27s%20That%20Girl%20x%20Drop%20It%20Like%20It%27s%20Hot\.zip/);
 assert.equal(zip.readUInt32LE(0),0x04034b50);
 assert.ok(zip.includes(Buffer.from('Edit.mp3')));
 assert.ok(!zip.includes(Buffer.from('Lesson.mp4')));
 assert.ok(!zip.includes(Buffer.from('Bonus.mp3')));
 assert.equal(state.events.length,1);
 const replay={};await s.download(replay,token);assert.equal(replay.status,410);
 state.row.paid_until=new Date(Date.now()-1000);
 for(const media of [false,true]){const expired={};await s.ticket(expired,user,'routine-01',media);assert.equal(expired.status,403);}
});

test('Ultra has its own billing amount; Pro cannot issue an Ultra download',async()=>{
 const pro=setup();
 await pro.subscription.checkout({},user,true,'pro');
 assert.equal(pro.state.requests[0].payload.amount,3000*USD_UAH_RATE);
 assert.equal(pro.state.row.amount_usd_cents,3000);
 const callback=pro.state.requests[0].payload.webHookUrls.chargeUrl.split('/').at(-1);
 pro.state.bankData={...bank(pro.state.row),summary:{totalPaid:1,totalFailed:0}};
 await pro.subscription.callback({},callback);
 const ticket={};await pro.subscription.ticket(ticket,user,'call-me-maybe-poker-face');assert.equal(ticket.status,200);
 const standard=setup();
 await standard.subscription.checkout({},user,true,'standard');
 standard.state.bankData={...bank(standard.state.row),summary:{totalPaid:1,totalFailed:0}};
 await standard.subscription.callback({},standard.state.requests[0].payload.webHookUrls.chargeUrl.split('/').at(-1));
 const denied={};await standard.subscription.ticket(denied,user,'call-me-maybe-poker-face');assert.equal(denied.status,403);
 standard.state.row.tier='legacy';
 const retained={};await standard.subscription.ticket(retained,user,'call-me-maybe-poker-face');assert.equal(retained.status,200);
});

test('new routines honor paid tiers and deliver only the matching audio files', async () => {
 const { state, subscription } = setup();
 const { slug, files: expected } = require('../config/routine-media.json').find(r => r.slug === 'y-que-fue-low');
 state.row = { customer_id: user.id, tier: 'standard', paid_until: new Date(Date.now() + 60000) };
 const denied = {};
 await subscription.ticket(denied, user, slug);
 assert.equal(denied.status, 403);
 const video = {};
 await subscription.ticket(video, user, slug, true);
 assert.equal(video.status, 200, 'Pro can watch an Ultra routine without unlocking its download');
 state.row.paid_until = new Date(Date.now() - 1000);
 const expired = {};
 await subscription.ticket(expired, user, slug, true);
 assert.equal(expired.status, 403);
 state.row.paid_until = new Date(Date.now() + 60000);
 const pro = {};
 await subscription.ticket(pro, user, 'suavemente-y-que-fue');
 assert.equal(pro.status, 200);
 for (const media of [false, true]) {
  const moved = {};
  await subscription.ticket(moved, user, 'yeah-la-vida-es-un-carnaval', media);
  assert.equal(moved.status, 200);
 }
 state.row.tier = 'pro';
 const ultra = {};
 await subscription.ticket(ultra, user, slug);
 assert.equal(ultra.status, 200);
 const response = new PassThrough();
 const chunks = [];
 response.on('data', chunk => chunks.push(chunk));
 response.writeHead = status => { response.status = status; };
 await subscription.download(response, ultra.data.url.split('/').at(-1));
 assert.equal(response.status, 200);
 assert.deepEqual(state.events.map(url => new URL(url).pathname.split('/').at(-1)), expected.map(file => file.fileId));
 assert.ok(expected.every(file => Buffer.concat(chunks).includes(Buffer.from(file.name))));
});

test('verified admin can audit an archive without a subscription; a matching unverified email cannot',async()=>{
 const email='admin@example.test';
 const {subscription:s,state}=setup(email);
 const denied={};await s.ticket(denied,{id:'admin',email},'routine-01');assert.equal(denied.status,403);
 const nonAdmin={};await s.ticket(nonAdmin,{id:'other',email:'other@example.test',email_verified_at:new Date()},'routine-01');assert.equal(nonAdmin.status,403);
 const approved={};await s.ticket(approved,{id:'admin',email,email_verified_at:new Date()},'routine-01');assert.equal(approved.status,200);
 const response=new PassThrough();response.resume();response.writeHead=status=>{response.status=status;};
 await s.download(response,approved.data.url.split('/').at(-1));
 assert.equal(response.status,200);assert.equal(state.events.length,1);
});

test('verified Free members can download and request original video for the reclassified routines',async()=>{
 const {subscription:s}=setup(null,[{...packManifest[0],slug:'routine-04'}]);
 assert.deepEqual(s.catalog.freeSlugs,['routine-04','jingle-bells-solomun','mozart-still-dre']);
 const denied={};await s.ticket(denied,{id:user.id},'routine-04',true);assert.equal(denied.status,403);
 const video={};await s.ticket(video,user,'routine-04',true);assert.equal(video.status,200);
 assert.match(video.data.url,/\/standard\/video\//);
 const archive={};await s.ticket(archive,user,'routine-04');assert.equal(archive.status,200);
 const response=new PassThrough();response.resume();response.writeHead=status=>{response.status=status;};
 await s.download(response,archive.data.url.split('/').at(-1));
 assert.equal(response.status,200);
});

test('library grants require an active subscription or a verified administrator',async()=>{
 const admin='owner@example.test';
 const {subscription,state}=setup(admin);
 const request=async who=>{const result={};await subscription.libraryTicket(result,who);return result;};
 assert.equal((await request(user)).status,403);
 assert.equal((await request({email:admin,id:'admin'})).status,403);
 assert.equal((await request({email:admin,id:'admin',email_verified_at:new Date()})).status,200);
 state.row={customer_id:user.id,tier:'standard',paid_until:new Date(Date.now()+60000)};
 assert.match((await request(user)).data.url,/^\/api\/v2\/standard\/video\/[\w-]{43}$/);
 state.row.paid_until=new Date(Date.now()-1000);
 assert.equal((await request(user)).status,403);
});


test('a paid top-up grants Ultra only through the existing Pro period and next-plan choice cancels renewal',async()=>{
 const {state,subscription}=setup(undefined,packManifest,true);
 await subscription.checkout({},user,true);
 const started=new Date(Date.now()-14*86400000);
 state.row.created_at=started;
 state.bankData={...bank(state.row),startDate:started.toISOString(),summary:{totalPaid:1}};
 await subscription.callback({},state.requests[0].payload.webHookUrls.chargeUrl.split('/').at(-1));

 const before={};
 await subscription.status(before,user);
 assert.equal(before.data.tier,'standard');
 // A subscriber at the current Pro price pays the $10 gap to Ultra.
 assert.equal(before.data.upgrade.amountCents,1000);
 // Someone who subscribed at the earlier $15 price, or before prices were recorded, still pays $15.
 const current=state.row.amount_usd_cents;
 for(const earlier of [1500,null]){
  state.row.amount_usd_cents=earlier;
  const quote={};
  await subscription.status(quote,user);
  assert.equal(quote.data.upgrade.amountCents,1500);
  assert.equal(quote.data.upgrade.amountKop,1500*USD_UAH_RATE);
 }
 state.row.amount_usd_cents=current;
 assert.equal(before.data.upgrade.amountKop,before.data.upgrade.amountCents*USD_UAH_RATE);
 const end=before.data.paidUntil;
 const tooLow={};
 await subscription.upgrade(tooLow,user,1);
 assert.equal(tooLow.status,409);
 const startedUpgrade={};
 await subscription.upgrade(startedUpgrade,user,before.data.upgrade.amountKop);
 assert.equal(startedUpgrade.status,201);
 const retry={};
 await subscription.upgrade(retry,user,before.data.upgrade.amountKop);
 assert.equal(retry.data.checkoutUrl,startedUpgrade.data.checkoutUrl);
 assert.equal(state.invoices.length,1);
 assert.equal(state.invoiceRequest.amount,state.invoices[0].amount_kop);

 const callbackId=state.invoices[0].id;
 await subscription.upgradeCallback({},callbackId);
 assert.equal(state.row.ultra_until,undefined);
 state.invoiceStatus='success';
 state.wrongAmount=true;
 await assert.rejects(subscription.upgradeCallback({},callbackId),/Unexpected Monobank upgrade payment/);
 assert.equal(state.row.ultra_until,undefined);
 state.wrongAmount=false;
 await subscription.upgradeCallback({},callbackId);
 await subscription.upgradeCallback({},callbackId);
 const after={};
 await subscription.status(after,user);
 assert.equal(after.data.tier,'pro');
 assert.equal(after.data.baseTier,'standard');
 assert.equal(+after.data.paidUntil,+end);
 assert.equal(+after.data.ultraUntil,+end);
 const ultraTicket={};
 await subscription.ticket(ultraTicket,user,'y-que-fue-low');
 assert.equal(ultraTicket.status,200);
 assert.equal(state.requests.filter(r=>r.path==='edit').length,0);

 const renewal={};
 await subscription.chooseNext(renewal,user,'pro');
 assert.equal(renewal.data.nextTier,'pro');
 assert.equal(renewal.data.cancelled,true);
 assert.equal(+renewal.data.paidUntil,+end);
 const earlyCheckout={};
 await subscription.checkout(earlyCheckout,user,true,'pro');
 assert.equal(earlyCheckout.status,409);
 await subscription.chooseNext({},user,'standard');
 assert.equal(state.row.next_tier,'standard');
 assert.equal(state.requests.filter(r=>r.path==='edit').length,1);

 state.invoiceStatus='reversed';
 await subscription.upgradeCallback({},callbackId);
 const refunded={};
 await subscription.status(refunded,user);
 assert.equal(refunded.data.tier,'standard');
 assert.equal(+refunded.data.paidUntil,+end);
});

test('missed renewal reconciles without charging or reactivating a cancelled mandate',async()=>{
 const {state,subscription}=setup();
 await subscription.checkout({},user,true);
 const started=new Date(Date.now()-40*86400000);
 state.row.created_at=started;
 state.row.paid_until=paidThrough(started,1);
 state.bankData={...bank(state.row),startDate:started.toISOString(),summary:{totalPaid:1,totalFailed:1}};
 await subscription.syncRenewals();
 assert.equal(+state.row.paid_until,+paidThrough(started,1));
 state.row.checked_at=null;
 state.bankData.summary.totalPaid=2;
 await Promise.all([subscription.syncRenewals(),subscription.syncRenewals()]);
 assert.equal(+state.row.paid_until,+paidThrough(started,2));
 await subscription.chooseNext({},user,'standard');
 assert.equal(state.row.cancelled_at,undefined);
 state.row.cancelled_at=new Date();
 state.row.checked_at=null;
 state.row.paid_until=paidThrough(started,1);
 await subscription.syncRenewals();
 assert.deepEqual(state.requests.map(x=>x.path),['create','status','status']);
});

test('nine new routines have separate audio archives and the requested access tiers',async()=>{
 const tiers={
  free:['jingle-bells-solomun','mozart-still-dre'],
  standard:['yeah-one-dance','loco-loco-go-loco','jump-around-everybody','vidrado-em-voce-gasolina'],
  pro:['runaway-dtmf','somebody-take-a-look-around','uptown-funk-billie-jean']
 };
 const seen=new Set();
 for(const [tier,slugs] of Object.entries(tiers))for(const slug of slugs){
  const {state,subscription:s}=setup();
  const item=require('../config/routine-media.json').find(r=>r.slug===slug);
  assert.equal(item.tier,tier);
  assert.equal(item.files.length,2);
  assert.equal(s.catalog.freeSlugs.includes(slug),tier==='free');
  assert.equal(s.catalog.proSlugs.includes(slug),tier==='pro');
  assert.ok(s.catalog.videoSlugs.includes(slug));
  for(const id of [item.videoId,...item.files.map(f=>f.fileId)]){
   assert.ok(id&&!seen.has(id));seen.add(id);
  }
  const free={};await s.ticket(free,user,slug);
  assert.equal(free.status,tier==='free'?200:403);
  state.row={customer_id:user.id,tier:'standard',paid_until:new Date(Date.now()+60000)};
  const pro={};await s.ticket(pro,user,slug);
  assert.equal(pro.status,tier==='pro'?403:200);
  state.row.tier='pro';
  const ultra={};await s.ticket(ultra,user,slug);
  assert.equal(ultra.status,200);
  const response=new PassThrough(),chunks=[];
  response.on('data',chunk=>chunks.push(chunk));
  response.writeHead=status=>{response.status=status;};
  await s.download(response,ultra.data.url.split('/').at(-1));
  assert.equal(response.status,200);
  assert.deepEqual(state.events.map(url=>new URL(url).pathname.split('/').at(-1)),item.files.map(f=>f.fileId));
  assert.ok(item.files.every(f=>/\.(mp3|aif)$/i.test(f.name)&&Buffer.concat(chunks).includes(Buffer.from(f.name))));
 }
});

test('a subscriber on the earlier $15 Pro price keeps that amount on renewal and in the owner notice',async()=>{
 const {subscription:s,state}=setup();
 await s.checkout({},user,true);
 const callback=state.requests[0].payload.webHookUrls.chargeUrl.split('/').at(-1);
 // The row as it was created before the price change.
 state.row.amount_kop=1500*USD_UAH_RATE;state.row.amount_usd_cents=1500;
 state.bankData={...bank(state.row),summary:{totalPaid:2,totalFailed:0}};
 await s.callback({},callback);
 assert.equal(state.row.amount_kop,1500*USD_UAH_RATE);
 assert.equal(state.row.amount_usd_cents,1500);
 assert.equal(state.notices[0].amount_kop,1500*USD_UAH_RATE);
 const paid={};await s.status(paid,user);assert.equal(paid.data.active,true);
 // A bank charge for any other amount is not accepted for this subscription.
 state.bankData={...bank(state.row),amount:2000*USD_UAH_RATE,summary:{totalPaid:3,totalFailed:0}};
 const before=state.row.paid_until;
 await s.callback({},callback).catch(()=>{});
 assert.deepEqual(state.row.paid_until,before);
});
