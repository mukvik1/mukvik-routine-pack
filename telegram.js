'use strict';
const crypto = require('node:crypto');

function createTelegramBot(settings, {pool, approveOrder, subscriptions = 'disabled', fetchImpl = fetch}) {
  if (settings.TELEGRAM_ENABLED !== 'true') return null;
  const {TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_ADMIN_CHAT_ID: ownerId, TELEGRAM_WEBHOOK_URL: webhookUrl} = settings;
  // Derive a separate webhook secret from the high-entropy BotFather token when no explicit secret is configured.
  const webhookSecret = settings.TELEGRAM_WEBHOOK_SECRET || (botToken && crypto.createHmac('sha256',botToken).update('routinepack-telegram-webhook-v1').digest('hex'));
  if (!/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(botToken || '') || !/^[A-Za-z0-9_-]{16,256}$/.test(webhookSecret || '') || !/^\d{4,20}$/.test(ownerId || '') || !/^https:\/\/[^\s/]+\/api\/v2\/telegram\/webhook$/.test(webhookUrl || '')) throw new Error('Telegram bot configuration is incomplete');
  const endpoint = 'https://api.telegram.org/bot' + botToken + '/';
  async function call(method, payload) {
    const result = await fetchImpl(endpoint + method, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
    const data = await result.json();
    if(method==='editMessageText' && data.error_code===400 && data.description?.includes('message is not modified'))return;
    if (!result.ok || !data.ok) throw new Error('Telegram API request failed: ' + method);
    return data.result;
  }
  const menu=[
    [['💵 Баланс','balance'],['💳 Подписки','subscriptions']],
    [['📊 Посещаемость','visits'],['💰 Общая статистика','stats']],
    [['🛍 Заказы','orders'],['⏳ Ожидают','pending']],
    [['🟢 Состояние','status'],['🧾 События','events']]
  ].map(row=>row.map(([text,key])=>({text,callback_data:'panel:'+key})));
  const send = (text, options = {}) => call('sendMessage',{chat_id:ownerId,text,disable_web_page_preview:true,...options});
  function panel(messageId, removeLegacy=false){
    return async (text,options={})=>{
      const reply_markup={inline_keyboard:[...(options.reply_markup?.inline_keyboard||[]),...menu]};
      if(!messageId && !removeLegacy)return send(text,{reply_markup});
      if(!messageId){
        // Telegram cannot remove a reply keyboard and attach inline buttons in one call.
        const sent=await send(text,{reply_markup:{remove_keyboard:true}});
        messageId=sent.message_id;
        if(!messageId)return;
      }
      return call('editMessageText',{chat_id:ownerId,message_id:messageId,text,disable_web_page_preview:true,reply_markup});
    };
  }
  const statusLabels=Object.freeze({awaiting_manual_review:'ожидает проверки оплаты',approved:'подтверждён',cancelled:'отменён',refunded:'возврат'});
  const eventLabels=Object.freeze({order_created:'создан заказ',manual_approved:'открыт доступ',monobank_paid:'Monobank подтвердил оплату, доступ открыт',monobank_reversed:'Monobank сообщил о возврате, доступ закрыт',download_started:'начата загрузка',registered:'подтверждена регистрация',subscription_paid:'оплачена подписка',cart_updated:'изменена корзина'});
  const statusLabel=value=>statusLabels[value]||'неизвестен';
  const eventLabel=value=>eventLabels[value]||'другое событие';
  const money=(cents,currency)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:currency||'USD'}).format(cents/100);
  const date=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Kyiv'})+' (Киев)';
  async function installWebhook() {
    if(settings.TELEGRAM_BOT_USERNAME) {
      const identity=await call('getMe',{});
      if(String(identity?.username||'').toLowerCase()!==settings.TELEGRAM_BOT_USERNAME.replace(/^@/,'').toLowerCase())throw new Error('Telegram bot username does not match configuration');
    }
    await call('setWebhook',{url:webhookUrl,secret_token:webhookSecret,allowed_updates:['message','callback_query'],drop_pending_updates:false});
    try {
      await call('setMyCommands',{scope:{type:'chat',chat_id:ownerId},language_code:'ru',commands:[
        {command:'start',description:'Открыть панель владельца'},
        {command:'help',description:'Показать команды'},
        {command:'balance',description:'💵 Баланс за всё время'},
        {command:'subscriptions',description:'💳 Подписки Pro и Ultra'},
        {command:'orders',description:'Последние заказы'},
        {command:'pending',description:'Заказы на проверке'},
        {command:'order',description:'Информация о заказе'},
        {command:'stats',description:'Подписки, посещаемость и заказы'},
        {command:'visits',description:'📊 Посещаемость сайта'},
        {command:'status',description:'Состояние подключений'},
        {command:'events',description:'Последние события'}
      ]});
    } catch(error) {console.error('Telegram command menu unavailable:',error.code||error.name||'error');}
    return true;
  }
  async function notify(orderId,kind) {
    await pool.query('INSERT INTO telegram_notifications(order_id,kind) VALUES($1,$2) ON CONFLICT DO NOTHING',[orderId,kind]);
  }
  async function flushNotifications() {
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const pending=await db.query("SELECT n.id,n.order_id,n.kind,o.status,o.total_cents,o.currency,c.email,paid.invoice_id,paid.amount_kop FROM telegram_notifications n JOIN orders o ON o.id=n.order_id JOIN customers c ON c.id=o.customer_id LEFT JOIN LATERAL (SELECT invoice_id,amount_kop FROM monobank_invoices WHERE order_id=o.id AND status IN ('success','reversed') ORDER BY id DESC LIMIT 1) paid ON true WHERE n.sent_at IS NULL AND n.attempts<20 ORDER BY n.id LIMIT 10 FOR UPDATE OF n SKIP LOCKED");
      for(const n of pending.rows) {
        try {
          const label=n.kind==='new_order'?'🛍 Новый заказ':n.kind==='monobank_paid'?'Monobank подтвердил оплату. Доступ открыт. Оформите чек.':n.kind==='monobank_reversed'?'Monobank сообщил о возврате. Доступ закрыт. Проверьте чек возврата.':'Заказ подтверждён';
          const payment=n.invoice_id?'\nMonobank invoice: '+n.invoice_id+'\nОплачено: '+money(n.amount_kop,'UAH'):'';
          await send(label+'\nНомер: '+n.order_id+'\nПокупатель: '+n.email+'\nКаталог: '+money(n.total_cents,n.currency)+payment+'\nСтатус: '+statusLabel(n.status), n.kind==='new_order'?{reply_markup:{inline_keyboard:[[{text:'Посмотреть заказ',callback_data:'view:'+n.order_id}]]}}:{});
          await db.query('UPDATE telegram_notifications SET sent_at=now(),attempts=attempts+1 WHERE id=$1',[n.id]);
        } catch {
          await db.query('UPDATE telegram_notifications SET attempts=attempts+1 WHERE id=$1',[n.id]);
        }
      }
      const alerts=await db.query(`SELECT a.id,a.order_id,a.stage,a.error_code,a.created_at,c.email,o.total_cents,o.currency,
        (SELECT string_agg(i.name,', ' ORDER BY i.product_code) FROM order_items i WHERE i.order_id=o.id) AS products
        FROM payment_alerts a JOIN orders o ON o.id=a.order_id JOIN customers c ON c.id=o.customer_id
        WHERE a.sent_at IS NULL AND a.attempts<20 ORDER BY a.id LIMIT 10 FOR UPDATE OF a SKIP LOCKED`);
      for(const a of alerts.rows){
        try{
          const reason=a.error_code==='MONOBANK_HTTP_401'||a.error_code==='MONOBANK_HTTP_403'?'Monobank отклонил авторизацию: проверьте ключ эквайринга.':a.stage==='exchange_rate'?'Не удалось получить актуальный курс USD/UAH.':a.error_code==='PAYMENT_DECLINED'?'Банк отклонил оплату.':a.error_code==='INVOICE_EXPIRED'?'Истёк срок платёжной ссылки.':'Ошибка платёжного сервиса. Проверьте журнал сервера по коду.';
          await send(['🚨 Ошибка оплаты','Покупатель: '+a.email,'Заказ: '+a.order_id,'Товары: '+(a.products||'—'),'Сумма: '+money(a.total_cents,a.currency),'Этап: '+a.stage,'Код: '+a.error_code,'Причина: '+reason,'Время: '+date(a.created_at)].join('\n'),{reply_markup:{inline_keyboard:[[{text:'Посмотреть заказ',callback_data:'view:'+a.order_id}]]}});
          await db.query('UPDATE payment_alerts SET sent_at=now(),attempts=attempts+1 WHERE id=$1',[a.id]);
        }catch{await db.query('UPDATE payment_alerts SET attempts=attempts+1 WHERE id=$1',[a.id]);}
      }
      const activity=await db.query("SELECT a.id,a.kind,a.payload,c.email FROM customer_activity a JOIN customers c ON c.id=a.customer_id WHERE a.sent_at IS NULL AND a.attempts<20 ORDER BY a.id LIMIT 10 FOR UPDATE OF a SKIP LOCKED");
      for(const a of activity.rows){
        try {
          const lines=[a.kind==='registered'?'👤 Новый зарегистрированный покупатель':'🛒 Изменение корзины','Покупатель: '+a.email];
          if(a.kind==='registered')lines.push('Email подтверждён.');
          else if(a.kind==='subscription_paid'){
            const {tier,amount_kop,paid_until}=a.payload;
            lines.splice(0,lines.length,'💳 Новая подписка Routine Pack','✅ Оплата подтверждена','',
              'Тариф: '+(tier==='pro'?'Ultra':tier==='standard'?'Pro':'Прежний тариф'),
              'Покупатель: '+a.email,'Сумма: '+money(amount_kop,'UAH'),
              'Доступ до: '+date(paid_until));
          }
          else {
            for(const item of a.payload.added||[])lines.push('Добавлено: '+item.name);
            for(const item of a.payload.removed||[])lines.push('Убрано: '+item.name);
            lines.push('В корзине: '+((a.payload.products||[]).map(item=>item.name).join(', ')||'пусто'));
          }
          await send(lines.join('\n'));
          await db.query('UPDATE customer_activity SET sent_at=now(),attempts=attempts+1 WHERE id=$1',[a.id]);
        } catch {
          await db.query('UPDATE customer_activity SET attempts=attempts+1 WHERE id=$1',[a.id]);
        }
      }
      await db.query('COMMIT');
    } catch(error) {await db.query('ROLLBACK');throw error;} finally {db.release();}
  }
  const orderIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  async function showOrder(id,send) {
    if(!orderIdPattern.test(id))return send('Неверный номер заказа.');
    const r=await pool.query("SELECT o.id,o.status,o.total_cents,o.currency,o.created_at,c.email,json_agg(json_build_object('name',i.name,'price_cents',i.price_cents) ORDER BY i.product_code) AS items FROM orders o JOIN customers c ON c.id=o.customer_id JOIN order_items i ON i.order_id=o.id WHERE o.id=$1 GROUP BY o.id,c.email",[id]);
    if(!r.rowCount)return send('Заказ не найден.');
    const x=r.rows[0];
    const reply_markup=x.status==='awaiting_manual_review'&&settings.MONOBANK_ENABLED!=='true'?{inline_keyboard:[[{text:'Я проверил оплату · подтвердить',callback_data:'confirm:'+id}]]}:undefined;
    await send('Заказ '+x.id+'\nПокупатель: '+x.email+'\nСтатус: '+statusLabel(x.status)+'\nСумма: '+money(x.total_cents,x.currency)+'\n'+x.items.map(item=>'• '+item.name+' — '+money(item.price_cents,x.currency)).join('\n')+'\nСоздан: '+date(x.created_at),reply_markup?{reply_markup}:{});
  }
  async function showSubscriptions(send,period='0',view='all',page=0){
    const report=await require('./subscription-report').subscriptionDetail(pool,period,view,page);
    return send(report.text,{reply_markup:report.reply_markup});
  }
  async function command(text,send) {
    const shortcuts={'💵 Баланс':'/balance','💳 Подписки':'/subscriptions','🛍 История заказов':'/orders','📊 Посещаемость':'/visits','🛍 Заказы':'/orders','⏳ Ожидают оплаты':'/pending','💰 Общая статистика':'/stats','🟢 Состояние':'/status','🧾 События':'/events'};
    text=shortcuts[text]||text;
    const [name,arg]=(text||'').trim().split(/\s+/,2);
    if(name==='/balance'){
      const report=await require('./payment-report').balancePage(pool,/^\d{1,6}$/.test(arg)?Number(arg):0);
      return send(report.text,{reply_markup:report.reply_markup});
    }
    if(name==='/subscriptions')return showSubscriptions(send);
    if(name==='/visits'){
      const days=['0','1','7','30'].includes(arg)?Number(arg):0;
      return send(await require('./analytics').report(pool,days),{reply_markup:{inline_keyboard:[[{text:'Сегодня',callback_data:'visits:1'},{text:'7 дней',callback_data:'visits:7'},{text:'30 дней',callback_data:'visits:30'}],[{text:'За всё время',callback_data:'visits:0'}]]}});
    }
    if(name==='/start'||name==='/help')return send('🎛 Панель владельца Routine Pack\n\n💵 /balance — подтверждённые оплаты за всё время\n💳 /subscriptions — оплаты и попытки оформить Pro / Ultra\n📊 /visits — посещаемость сайта\n🛍 /orders — последние заказы\n⏳ /pending — заказы, ожидающие оплаты\n/order UUID — подробности заказа\n💰 /stats — общая сводка по подпискам и сайту\n🟢 /status — состояние подключений\n🧾 /events — история событий\nПри оплате Monobank доступ открывается автоматически после подтверждения банка. Чек оформляйте вручную.');
    if(name==='/status') {
      const mailProvider=settings.MAIL_PROVIDER||'smtp';
      const mailKeys={resend:['RESEND_API_KEY'],gmail_api:['GMAIL_OAUTH_CLIENT_ID','GMAIL_OAUTH_CLIENT_SECRET','GMAIL_OAUTH_REFRESH_TOKEN'],smtp:['SMTP_HOST','SMTP_USER','SMTP_PASSWORD']}[mailProvider];
      const emailReady=Boolean(mailKeys&&settings.SMTP_FROM&&mailKeys.every(key=>Boolean(settings[key])));
      const filesReady=Boolean(settings.GOOGLE_SERVICE_ACCOUNT_JSON&&settings.COMMERCE_FILES_JSON);
      return send([
        'Состояние Routine Pack',
        'Бот: на связи',
        'Кабинет: '+(settings.COMMERCE_ENABLED==='true'?'включён':'выключен'),
        'Оформление подписок: '+({public:'доступно клиентам',pilot:'только владельцу',disabled:'недоступно'})[subscriptions],
        'Почта: '+(emailReady?'настройки указаны · доставка писем не проверялась':'не хватает настроек отправки'),
        'Защищённая выдача: '+(filesReady?'настройки указаны · скачивание ZIP не проверялось':'не хватает настроек доступа к файлам'),
        'Monobank (старые разовые заказы): '+(settings.MONOBANK_ENABLED==='true'?'включён':'выключен')
      ].join('\n'));
    }
    if(name==='/events') {
      const r=await pool.query("SELECT * FROM (SELECT e.order_id,e.event_type,e.created_at,c.email FROM order_events e JOIN orders o ON o.id=e.order_id JOIN customers c ON c.id=o.customer_id UNION ALL SELECT NULL::uuid AS order_id,a.kind AS event_type,a.created_at,c.email FROM customer_activity a JOIN customers c ON c.id=a.customer_id) history ORDER BY created_at DESC LIMIT 20");
      return send(r.rows.length?r.rows.map(e=>date(e.created_at)+' · '+eventLabel(e.event_type)+' · '+(e.email||'')+(e.order_id?' · '+e.order_id:'')).join('\n').slice(0,4000):'Событий пока нет.');
    }
    if(name==='/stats') {
      const period=['0','1','7','30'].includes(arg)?arg:'7';
      const {subscriptionDetail,subscriptionPeriods}=require('./subscription-report');
      const results=await Promise.allSettled([
        subscriptionDetail(pool,period),
        require('./analytics').report(pool,Number(period)),
        pool.query("SELECT count(*)::int AS orders,count(*) FILTER (WHERE status='awaiting_manual_review')::int AS pending,count(*) FILTER (WHERE status='approved')::int AS approved,(SELECT count(*)::int FROM order_events WHERE event_type='download_started') AS downloads FROM orders")
      ]);
      for(const result of results){
        if(result.status==='rejected')console.error('Telegram statistics section unavailable:',result.reason?.code||result.reason?.name||'error');
      }
      const [subscriptions,traffic,orders]=results.map(result=>result.status==='fulfilled'?result.value:null);
      const x=orders?.rows[0];
      const text=[
        subscriptions?.overview||'💳 Сводка по подпискам временно недоступна.',
        traffic||'📊 Посещаемость временно недоступна.',
        x?'🛍 Разовые покупки · за всё время\nЗаказов: '+x.orders+' · Ждут проверки: '+x.pending+
          '\nПодтверждено: '+x.approved+' · Начато загрузок: '+x.downloads:'🛍 История разовых покупок временно недоступна.'
      ].join('\n\n');
      const periodButtons=['1','7','30','0'].map(value=>({
        text:(value===period?'✓ ':'')+subscriptionPeriods[value],
        callback_data:'stats:'+value
      }));
      return send(text,{reply_markup:{inline_keyboard:[periodButtons,[{text:'💳 Подписки',callback_data:'subs:'+period+':all:0'}]]}});
    }
    if(name==='/pending'||name==='/orders') {
      const r=await pool.query("SELECT o.id,o.status,o.total_cents,o.currency,c.email FROM orders o JOIN customers c ON c.id=o.customer_id WHERE ($1::boolean=false OR o.status='awaiting_manual_review') ORDER BY o.created_at DESC LIMIT 20",[name==='/pending']);
      return send('Разовые заказы · подписки отдельно: /subscriptions\n\n'+(r.rows.length?r.rows.map(o=>o.id+' · '+statusLabel(o.status)+' · '+money(o.total_cents,o.currency)+' · '+o.email).join('\n'):'Заказов пока нет.'));
    }
    if(name==='/order')return showOrder(arg||'',send);
    return send('Список команд: /help');
  }
  function authorized(id,chat) {return String(id)===ownerId && String(chat)===ownerId;}
  async function handle(req,res) {
    const reply=status=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end();};
    const supplied=String(req.headers['x-telegram-bot-api-secret-token']||'');
    const a=Buffer.from(supplied),b=Buffer.from(webhookSecret);
    if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return reply(401);
    let size=0,parts=[];
    for await (const chunk of req) {size+=chunk.length;if(size>16384)return reply(413);parts.push(chunk);}
    let update;
    try {update=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400);}
    if(!Number.isSafeInteger(update.update_id)||update.update_id<0)return reply(400);
    const message=update.message,callback=update.callback_query;
    const actor=message?.from?.id ?? callback?.from?.id;
    const chat=message?.chat?.id ?? callback?.message?.chat?.id;
    // Telegram user ID and private chat ID must both match the owner's configured ID.
    if(!authorized(actor,chat))return reply(200);
    const claimed=await pool.query('INSERT INTO telegram_updates(update_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING update_id',[update.update_id]);
    if(!claimed.rowCount)return reply(200);
    try {
      if(message?.text)await command(message.text,panel(null,message.text==='/start'||!message.text.startsWith('/')));
      if(callback) {
        await call('answerCallbackQuery',{callback_query_id:callback.id});
        const send=panel(callback.message?.message_id);
        const data=String(callback.data||'');
        const [action,id]=data.split(':');
        const subs=/^subs:(0|1|7|30):(all|active|overdue|cancelled):([0-9]{1,4})$/.exec(data);
        if(action==='panel' && menu.some(row=>row.some(button=>button.callback_data===data)))await command('/'+id,send);
        if(action==='balance' && /^\d{1,6}$/.test(id))await command('/balance '+id,send);
        if(subs)await showSubscriptions(send,subs[1],subs[2],Number(subs[3]));
        if((action==='visits'||action==='stats')&&['0','1','7','30'].includes(id))await command('/'+action+' '+id,send);
        if(orderIdPattern.test(id||'')&&action==='view')await showOrder(id,send);
        if(orderIdPattern.test(id||'')&&action==='confirm') {
          await send('Вы лично проверили оплату заказа '+id+'? После подтверждения покупатель получит доступ.',{reply_markup:{inline_keyboard:[[{text:'Да · открыть доступ',callback_data:'approve:'+id},{text:'Отмена',callback_data:'cancel:'+id}]]}});
        }
        if(orderIdPattern.test(id||'')&&action==='approve') {
          const result=await approveOrder(id);
          await send(result.status==='approved'?'Доступ по заказу '+id+' открыт'+(result.alreadyApproved?' (уже был открыт)':''):('Не удалось подтвердить заказ '+id+': '+(result.error==='Customer purchases are not enabled.'?'выдача покупателям ещё не включена':result.error==='Order cannot be approved.'?'заказ нельзя подтвердить в текущем статусе':'проверьте заказ и попробуйте позже')));
        }
        if(action==='cancel')await send('Подтверждение отменено.');
      }
      reply(200);
    }catch(error) {
      // Failed updates are retried by Telegram; approval itself is idempotent in PostgreSQL.
      await pool.query('DELETE FROM telegram_updates WHERE update_id=$1',[update.update_id]);
      reply(503);
    }
  }
  return {handle,installWebhook,notify,flushNotifications};
}
module.exports={createTelegramBot};

