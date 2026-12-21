'use strict';

const {paidThrough} = require('./standard-subscription');
// Historical subscription prices in USD cents, independent of today's FX.
const monthlyCents = row => row.cents ?? (row.tier === 'pro' ? 2500 : 1500);
const externalCents = 4900; // One external payment, never written back on refresh.
const usd = cents => '$' + (cents / 100).toFixed(2);

// Reconciliation stores paidThrough(bankStart, summary.totalPaid), not a
// transaction journal. Recover the count only within the checkout window.
// Month-end clamping can shift a timestamp back by up to three days.
function paymentCount(row, timeline) {
  if (!row.paid_until) return 0;
  const start = +new Date(row.created_at);
  const end = +new Date(row.paid_until);
  const expiry = +new Date(row.checkout_expires_at);
  const months = Math.round((end - start) / (365.2425 / 12 * 86400000));
  if (months < 1 || months > 1200 || !(expiry >= start && expiry - start < 86400000)) return null;
  // Check each possible UTC start day, preserving the bank's time of day.
  const day = 86400000;
  for (let t = Math.floor((start - 60000) / day) * day + end % day; t <= expiry; t += day) {
    if (t >= start - 60000 && +paidThrough(t, months) === end) {
      if (timeline) timeline.start = new Date(t);
      return months;
    }
  }
  return null;
}

function chargeLines(row, fmt) {
  const count = paymentCount(row);
  const lines = [];
  if (count) {
    lines.push('✅ Оплат: '+count+' × '+usd(monthlyCents(row))+' = '+usd(count*monthlyCents(row))+' · '+
      (count===1?'повторных списаний нет':'продлений: '+(count-1)));
  } else if (count===null) lines.push('⚠️ Оплата была · число продлений требует сверки');
  else if (row.first_paid_at) lines.push('⚠️ Была оплата, сейчас нет подтверждённого периода');
  else if (row.checked_at) lines.push('○ Подтверждённых списаний нет');
  else lines.push('○ Нет данных банка');
  if (row.checked_at) lines.push('Проверено: '+fmt(row.checked_at));
  return lines;
}

const kyiv = new Intl.DateTimeFormat('ru-RU', {
  timeZone:'Europe/Kyiv', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'
});
const fmt = value => value ? kyiv.format(new Date(value)) : 'дата неизвестна';
async function balancePage(pool, page=0) {
  const entries=[];
  const add=(row,at,label,cents,when)=>entries.push({
    at:+new Date(at)||0,
    text:[String(row.email||'Клиент неизвестен').slice(0,254),
      label+' · '+usd(cents)+' · '+(row.amount_kop/100).toFixed(2)+' грн',when].join('\n')
  });
  const {rows} = await pool.query(`
    SELECT 'subscription' AS kind,s.tier,s.created_at,s.checkout_expires_at,s.paid_until,
           s.amount_kop,s.amount_usd_cents AS cents,c.email,s.first_paid_at AS confirmed,s.id::text AS ref
      FROM standard_subscriptions s JOIN customers c ON c.id=s.customer_id WHERE s.paid_until IS NOT NULL
    UNION ALL
    SELECT 'upgrade',NULL,i.created_at,NULL,i.period_end,i.amount_kop,i.amount_usd_cents,c.email,NULL,i.invoice_id
      FROM standard_upgrade_invoices i JOIN standard_subscriptions s ON s.id=i.subscription_id
      JOIN customers c ON c.id=s.customer_id WHERE i.status='success'
    UNION ALL
    SELECT 'order',NULL,i.created_at,NULL,NULL,i.amount_kop,o.total_cents,c.email,o.approved_at,o.id::text
      FROM monobank_invoices i JOIN orders o ON o.id=i.order_id JOIN customers c ON c.id=o.customer_id
      WHERE i.status='success' AND o.status='approved' ORDER BY ref`);
  let initial=0, renewals=0, upgrades=0, orders=0, kop=0, uncertain=0;
  for (const row of rows) {
    if (row.kind==='subscription') {
      const timeline={};
      const count=paymentCount(row,timeline);
      if (count===null) uncertain++;
      const price=monthlyCents(row);
      const plan={standard:'Pro',pro:'Ultra',legacy:'Прежний тариф'}[row.tier];
      add(row,row.confirmed||timeline.start,plan+' · первая оплата',price,
        'Подтверждение: '+fmt(row.confirmed)+(timeline.start?'\nНачало доступа: '+fmt(timeline.start):''));
      for(let n=1;n<count;n++){
        const start=paidThrough(timeline.start,n);
        add(row,start,plan+' · продление №'+n,price,
          'Период: '+fmt(start)+' — '+fmt(paidThrough(timeline.start,n+1)));
      }
      initial+=price;
      renewals+=((count??1)-1)*price;
      kop+=(count??1)*row.amount_kop;
    } else {
      kop+=row.amount_kop;
      if (row.kind==='order') {
        orders+=row.cents;
        add(row,row.confirmed,'Заказ '+row.ref,row.cents,'Подтверждение: '+fmt(row.confirmed));
      }
      // Prorated upgrades existed only at the historical rate of 47.
      else {
        const amount=row.cents ?? (row.amount_kop < 46000 || new Date(row.created_at)<new Date('2026-11-27T00:00:00Z')
        ? Math.round(row.amount_kop/47) : 1000);
        upgrades+=amount;
        add(row,row.created_at,'Доплата за Ultra',amount,'Счёт создан: '+fmt(row.created_at)+' · доступ до '+fmt(row.paid_until));
      }
    }
  }
  const site=initial+renewals+upgrades+orders;
  entries.sort((a,b)=>b.at-a.at);
  const size=5, pages=Math.max(1,Math.ceil(entries.length/size));
  page=Math.min(page,pages-1);
  const buttons=[];
  if(page)buttons.push({text:'← Назад',callback_data:'balance:'+(page-1)});
  buttons.push({text:'↻ Обновить',callback_data:'balance:'+page});
  if(page+1<pages)buttons.push({text:'Далее →',callback_data:'balance:'+(page+1)});
  const text=[
    '💵 Баланс · всё время','',
    'Первые оплаты: '+usd(initial),
    'Повторные списания: '+usd(renewals),
    'Доплаты за Ultra: '+usd(upgrades),
    'Разовые оплаты Monobank: '+usd(orders),
    'Всего через сайт: '+usd(site)+' ('+(kop/100).toFixed(2)+' грн)',
    'Вне сайта: +'+usd(externalCents)+' · плательщик и дата не указаны','',
    (uncertain?'Минимум: ':'Итого: ')+usd(site+externalCents),
    ...(uncertain?['⚠️ Только первая оплата учтена у подписок: '+uncertain+'. Продления требуют сверки.']:[]),
    'До комиссий. Время Киева. Даты продлений — границы оплаченных периодов. Точное время списания не сохранено.',
    '', 'Операции на сайте · '+(page+1)+'/'+pages,
    ...entries.slice(page*size,(page+1)*size).map(e=>'\n'+e.text),
    ...(!entries.length?['Оплат на сайте пока нет.']:[])
  ].join('\n');
  return {text,reply_markup:{inline_keyboard:[buttons]}};
}
async function balanceReport(pool){return (await balancePage(pool)).text;}
module.exports={balancePage,balanceReport,chargeLines,paymentCount};
