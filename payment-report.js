'use strict';

const {paidThrough} = require('./standard-subscription');
// Historical subscription prices in USD cents, independent of today's FX.
const monthlyCents = tier => tier === 'pro' ? 2500 : 1500;
const externalCents = 4900; // One external payment, never written back on refresh.
const usd = cents => '$' + (cents / 100).toFixed(2);

// Reconciliation stores paidThrough(bankStart, summary.totalPaid), not a
// transaction journal. Recover the count only within the checkout window.
// Month-end clamping can shift a timestamp back by up to three days.
function paymentCount(row) {
  if (!row.paid_until) return 0;
  const start = +new Date(row.created_at);
  const end = +new Date(row.paid_until);
  const expiry = +new Date(row.checkout_expires_at);
  const months = Math.round((end - start) / (365.2425 / 12 * 86400000));
  if (months < 1 || months > 1200 || !(expiry >= start && expiry - start < 86400000)) return null;
  // Check each possible UTC start day, preserving the bank's time of day.
  const day = 86400000;
  for (let t = Math.floor((start - 60000) / day) * day + end % day; t <= expiry; t += day) {
    if (t >= start - 60000 && +paidThrough(t, months) === end) return months;
  }
  return null;
}

function chargeLines(row, fmt) {
  const count = paymentCount(row);
  const lines = [];
  if (count) {
    lines.push('✅ Оплат: '+count+' × '+usd(monthlyCents(row.tier))+' = '+usd(count*monthlyCents(row.tier))+' · '+
      (count===1?'повторных списаний нет':'продлений: '+(count-1)));
  } else if (count===null) lines.push('⚠️ Оплата была · число продлений требует сверки');
  else if (row.first_paid_at) lines.push('⚠️ Была оплата, сейчас нет подтверждённого периода');
  else if (row.checked_at) lines.push('○ Подтверждённых списаний нет');
  else lines.push('○ Нет данных банка');
  if (row.checked_at) lines.push('Проверено: '+fmt(row.checked_at));
  return lines;
}

async function balanceReport(pool) {
  const {rows} = await pool.query(`
    SELECT 'subscription' AS kind,tier,created_at,checkout_expires_at,paid_until,
           amount_kop,NULL::int AS cents FROM standard_subscriptions WHERE paid_until IS NOT NULL
    UNION ALL
    SELECT 'upgrade',NULL,created_at,NULL,NULL,amount_kop,NULL
      FROM standard_upgrade_invoices WHERE status='success'
    UNION ALL
    SELECT 'order',NULL,NULL,NULL,NULL,i.amount_kop,o.total_cents
      FROM monobank_invoices i JOIN orders o ON o.id=i.order_id
      WHERE i.status='success' AND o.status='approved'`);
  let initial=0, renewals=0, upgrades=0, orders=0, kop=0, uncertain=0;
  for (const row of rows) {
    if (row.kind==='subscription') {
      const count=paymentCount(row);
      if (count===null) uncertain++;
      const price=monthlyCents(row.tier);
      initial+=price;
      renewals+=((count??1)-1)*price;
      kop+=(count??1)*row.amount_kop;
    } else {
      kop+=row.amount_kop;
      if (row.kind==='order') orders+=row.cents;
      // Prorated upgrades existed only at the historical rate of 47.
      else upgrades+=row.amount_kop < 46000 || new Date(row.created_at)<new Date('2026-11-27T00:00:00Z')
        ? Math.round(row.amount_kop/47) : 1000;
    }
  }
  const site=initial+renewals+upgrades+orders;
  return [
    '💵 Баланс · всё время','',
    'Первые оплаты: '+usd(initial),
    'Повторные списания: '+usd(renewals),
    'Доплаты за Ultra: '+usd(upgrades),
    'Разовые оплаты Monobank: '+usd(orders),
    'Всего через сайт: '+usd(site)+' ('+(kop/100).toFixed(2)+' грн)',
    'Отдельно: +'+usd(externalCents),'',
    (uncertain?'Минимум: ':'Итого: ')+usd(site+externalCents),
    ...(uncertain?['⚠️ Только первая оплата учтена у подписок: '+uncertain+'. Продления требуют сверки.']:[]),
    'До комиссий. По сохранённым данным банка. Продления рассчитаны по оплаченным периодам.'
  ].join('\n');
}
module.exports={balanceReport,chargeLines,paymentCount};
