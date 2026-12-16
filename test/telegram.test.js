'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {createTelegramBot}=require('../telegram');

test('Telegram owner-only webhook, duplicate update, confirmation and approval',async()=>{
 const calls=[],granted=[];
 const order='d482b8f8-8d36-49d9-ac09-4077a802d77b';
 const owner=123456789;
 const pool={query:async(sql,args)=>{
  if(sql.includes('telegram_updates')){if(pool.seen.has(args[0]))return {rowCount:0};pool.seen.add(args[0]);return {rowCount:1};}
  if(sql.includes("'subscription' AS kind"))return {rows:[]};
  if(sql.includes('WITH bounds AS'))return {rows:[{
   registrations:3,started:2,errors:1,pro:0,ultra:1,active:1,pending:1,expired:0,paid:1,cancelled:0,
   items:[{email:'buyer@example.test',tier:'pro',state:'active',created_at:'2026-11-16T02:00:00Z'}]
  }]};
  if(sql.includes('count(*)::int'))return {rows:[{orders:1,pending:1,approved:0,downloads:0}]};
  if(sql.includes('GROUP BY section'))return {rows:[{section:'price',views:4}]};
  if(sql.includes('min(visit_day)'))return {rows:[{first:'2026-11-16'}]};
  if(sql.includes('FROM site_traffic'))return {rows:[{people:2,views:4}]};
  if(sql.includes('json_agg'))return {rowCount:1,rows:[{id:order,status:'awaiting_manual_review',total_cents:600,currency:'USD',created_at:'2026-10-01T12:00:00Z',email:'buyer@example.test',items:[{name:'ROUTINE 03',price_cents:600}]}]};
  if(sql.includes('FROM orders o JOIN customers c'))return {rows:[{id:order,status:'awaiting_manual_review',total_cents:600,currency:'USD',email:'buyer@example.test'}]};
  if(sql.includes('FROM order_events e'))return {rows:[{order_id:order,event_type:'order_created',created_at:'2026-10-01T12:00:00Z'}]};
  throw Error('Unexpected query: '+sql);
 },seen:new Set()};
 const config={TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef',TELEGRAM_WEBHOOK_SECRET:'very-secret-token-12345',TELEGRAM_ADMIN_CHAT_ID:String(owner),TELEGRAM_BOT_USERNAME:'Routinepack_bot',TELEGRAM_WEBHOOK_URL:'https://example.test/api/v2/telegram/webhook'};
 const bot=createTelegramBot(config,{pool,approveOrder:async id=>{granted.push(id);return {status:'approved'};},fetchImpl:async(url,options)=>{
  calls.push({method:url.split('/').at(-1),body:JSON.parse(options.body)});
  return new Response(JSON.stringify({ok:true,result:url.endsWith('/getMe')?{username:'Routinepack_bot'}:{message_id:71}}),{status:200,headers:{'Content-Type':'application/json'}});
 }});
 const server=http.createServer((req,res)=>bot.handle(req,res));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
  const target='http://127.0.0.1:'+server.address().port;
  const send=(update,secret=config.TELEGRAM_WEBHOOK_SECRET)=>fetch(target,{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret,'Content-Type':'application/json'},body:JSON.stringify(update)});
  const command=(id,from,chat)=>({update_id:id,message:{from:{id:from},chat:{id:chat},text:'/stats'}});
  assert.equal((await send(command(1,owner,owner),'wrong-secret-token-1234')).status,401);
  assert.equal((await send(command(2,owner+1,owner+1))).status,200);
  assert.equal(calls.length,0);
  assert.equal((await send(command(3,owner,owner))).status,200);
  assert.equal((await send(command(3,owner,owner))).status,200);
  assert.equal(calls.filter(x=>x.method==='sendMessage').length,1);
  const callback=(id,data)=>({update_id:id,callback_query:{id:'callback-'+id,from:{id:owner},message:{chat:{id:owner}},data}});
  assert.equal((await send(callback(4,'confirm:'+order))).status,200);
  assert.equal(granted.length,0);
  assert.equal((await send(callback(5,'approve:'+order))).status,200);
  assert.equal((await send(callback(5,'approve:'+order))).status,200);
  assert.deepEqual(granted,[order]);
  assert.equal(calls.filter(x=>x.method==='answerCallbackQuery').length,2);
  assert.match(calls.find(x=>x.method==='sendMessage').body.text,/Заказов: 1/);
  const stats=calls.find(x=>x.method==='sendMessage').body;
  assert.match(stats.text,/^💳 Подписки Routine Pack · 7 дней/);
  assert.match(stats.text,/Первые оплаты: 1 · Ошибки оформления: 1/);
  assert.match(stats.text,/Посетители: 2 \(приблизительно\)/);
  assert.match(stats.text,/Просмотры: 4/);
  assert.equal(stats.reply_markup.inline_keyboard[0][1].text,'✓ 7 дней');
  async function textCommand(id,value){
   return send({update_id:id,message:{from:{id:owner},chat:{id:owner},text:value}});
  }
  const beforeStart=calls.length;
  assert.equal((await textCommand(300,'/start')).status,200);
  assert.equal((await textCommand(300,'/start')).status,200);
  assert.deepEqual(calls.slice(beforeStart).map(c=>c.method),['sendMessage']);
  const keyboard=calls.at(-1).body.reply_markup;
  assert.equal(keyboard.is_persistent,true);
  assert.deepEqual(keyboard.keyboard.map(row=>row.map(b=>b.text)),[
    ['💵 Баланс'],['💳 Подписки','📊 Посещаемость'],
    ['🛍 История заказов','💰 Общая статистика'],['🟢 Состояние','🧾 События']
  ]);
  assert.equal((await textCommand(301,'/balance')).status,200);
  assert.match(calls.at(-1).body.text,/💵 Баланс/);
  assert.equal(calls.length,beforeStart+2);
  assert.equal((await textCommand(6,'/help')).status,200);
  assert.equal((await textCommand(7,'/orders')).status,200);
  assert.equal((await textCommand(8,'/order '+order)).status,200);
  assert.equal((await textCommand(9,'/events')).status,200);
  assert.equal((await textCommand(10,'/status')).status,200);
  assert.equal((await textCommand(11,'💳 Подписки')).status,200);
  const report=calls.at(-1).body;
  assert.equal((await textCommand(200,'💵 Баланс')).status,200);
  assert.match(calls.at(-1).body.text,/Итого: \$49\.00/);
  assert.equal(calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data,'balance:0');
  assert.match(report.text,/Сейчас активны: 1 \(Pro: 0, Ultra: 1\)/);
  assert.match(report.text,/buyer@example.test · Ultra · оплачено · доступ активен/);
  assert.equal(report.reply_markup.inline_keyboard[0][3].text,'✓ Всё время');
  assert.equal((await send(callback(12,'subs:30:cancelled:2'))).status,200);
  assert.match(calls.at(-1).body.text,/Отмены · 30 дней · стр. 3/);
  const sentCount=calls.filter(x=>x.method==='sendMessage').length;
  for(const [n,data] of ['panel:balance','balance:0','panel:subscriptions','subs:0:active:0','visits:7','stats:30'].entries()){
    const update=callback(400+n,data);
    update.callback_query.message.message_id=71;
    assert.equal((await send(update)).status,200);
    assert.equal(calls.at(-1).method,'editMessageText');
    assert.equal(calls.at(-1).body.message_id,71);
  }
  assert.equal(calls.filter(x=>x.method==='sendMessage').length,sentCount);
  const messages=calls.filter(x=>x.method==='sendMessage'||x.method==='editMessageText').map(x=>x.body.text);
  assert.ok(messages.some(x=>x.includes('Панель владельца Routine Pack')));
  assert.ok(messages.some(x=>x.includes('ожидает проверки оплаты')));
  assert.ok(messages.some(x=>x.includes('Покупатель: buyer@example.test')));
  assert.ok(messages.some(x=>x.includes('создан заказ')));
  assert.ok(messages.some(x=>x.includes('Почта: не хватает настроек отправки')&&x.includes('Защищённая выдача: не хватает настроек доступа к файлам')));
  assert.ok(messages.some(x=>x.includes('Вы лично проверили оплату заказа')));
  assert.ok(messages.some(x=>x.includes('Доступ по заказу')));
  assert.ok(!messages.some(x=>/Order approved|Final check|No orders|Access granted|Buyer:|Status:|Orders:/.test(x)));

  assert.equal((await send(callback(13,'stats:30'))).status,200);
  assert.match(calls.at(-1).body.text,/^💳 Подписки Routine Pack · 30 дней/);
  assert.equal(calls.at(-1).body.reply_markup.inline_keyboard[0][2].text,'✓ 30 дней');

  await bot.installWebhook();
  assert.equal(calls.find(x=>x.method==='getMe').method,'getMe');
  const webhook=calls.find(x=>x.method==='setWebhook').body;
  assert.equal(webhook.secret_token,config.TELEGRAM_WEBHOOK_SECRET);
  assert.equal(webhook.drop_pending_updates,false);
  const menu=calls.find(x=>x.method==='setMyCommands').body;
  assert.equal(menu.language_code,'ru');
  assert.equal(menu.scope.chat_id,String(owner));
  assert.equal(menu.commands.find(x=>x.command==='orders').description,'Последние заказы');
  assert.equal(menu.commands.find(x=>x.command==='status').description,'Состояние подключений');
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('A token for a different Telegram bot cannot register the owner webhook',async()=>{
 const methods=[];
 const bot=createTelegramBot({
  TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef',
  TELEGRAM_WEBHOOK_SECRET:'very-secret-token-12345',TELEGRAM_ADMIN_CHAT_ID:'123456789',
  TELEGRAM_BOT_USERNAME:'Routinepack_bot',TELEGRAM_WEBHOOK_URL:'https://example.test/api/v2/telegram/webhook'
 },{pool:{},approveOrder:async()=>{throw Error('No approval');},fetchImpl:async url=>{
  methods.push(url.split('/').at(-1));
  return new Response(JSON.stringify({ok:true,result:{username:'another_bot'}}),{status:200});
 }});
 await assert.rejects(bot.installWebhook(),/does not match/);
 assert.deepEqual(methods,['getMe']);
});

test('New-order notifications are in Russian and keep private file IDs out of messages',async()=>{
 const sent=[];
 const order='d482b8f8-8d36-49d9-ac09-4077a802d77b';
 const db={query:async sql=>{
  if(sql.includes('FROM customer_activity')||sql.includes('FROM payment_alerts'))return {rows:[]};
  if(sql.includes('FROM telegram_notifications'))return {rows:[{id:1,order_id:order,kind:'new_order',status:'awaiting_manual_review',total_cents:4900,currency:'USD',email:'buyer@example.test'}]};
  return {rowCount:1};
 },release:()=>{}};
 const bot=createTelegramBot({
  TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef',
  TELEGRAM_ADMIN_CHAT_ID:'123456789',TELEGRAM_BOT_USERNAME:'Routinepack_bot',
  TELEGRAM_WEBHOOK_URL:'https://example.test/api/v2/telegram/webhook'
 },{pool:{connect:async()=>db},approveOrder:async()=>({}),fetchImpl:async(url,options)=>{
  sent.push({method:url.split('/').at(-1),payload:JSON.parse(options.body)});
  return new Response(JSON.stringify({ok:true,result:true}),{status:200});
 }});
 await bot.flushNotifications();
 const message=sent.find(x=>x.method==='sendMessage').payload;
 assert.match(message.text,/Новый заказ/);
 assert.ok(message.text.includes('Покупатель: buyer@example.test'));
 assert.match(message.text,/Статус: ожидает проверки оплаты/);
 assert.equal(message.reply_markup.inline_keyboard[0][0].text,'Посмотреть заказ');
 assert.doesNotMatch(message.text,/privateFile|https:\/\/drive/);
});

test('owner receives Monobank confirmation with UAH amount and manual receipt reminder',async()=>{
 const sent=[];
 const db={query:async sql=>sql.includes('FROM telegram_notifications')?{rows:[{id:1,order_id:'d482b8f8-8d36-49d9-ac09-4077a802d77b',kind:'monobank_paid',status:'approved',total_cents:4900,currency:'USD',email:'buyer@example.test',invoice_id:'p2_paid',amount_kop:202125}]}:(sql.includes('FROM customer_activity')||sql.includes('FROM payment_alerts'))?{rows:[]}:{rowCount:1},release(){}};
 const bot=createTelegramBot({TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef',TELEGRAM_ADMIN_CHAT_ID:'123456789',TELEGRAM_WEBHOOK_URL:'https://example.test/api/v2/telegram/webhook'},
  {pool:{connect:async()=>db},approveOrder:async()=>{throw Error('Manual approval must not run');},fetchImpl:async(url,options)=>{sent.push(JSON.parse(options.body));return new Response(JSON.stringify({ok:true,result:true}),{status:200});}});
 await bot.flushNotifications();
 const notice=sent.find(x=>x.chat_id==='123456789');
 assert.match(notice.text,/Monobank подтвердил оплату/);
 assert.match(notice.text,/Оформите чек/);
 assert.match(notice.text,/p2_paid/);
 assert.match(notice.text,/2\s?021,25\s?₴|2\s?021,25\s?грн/u);
});

