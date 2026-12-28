'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {paymentCount,chargeLines,balanceReport}=require('../payment-report');
const sub={kind:'subscription',tier:'standard',created_at:'2026-01-31T23:30Z',
  checkout_expires_at:'2026-02-01T00:30Z',paid_until:'2026-02-28T23:45Z',amount_kop:70500};

test('month-end, midnight checkout, renewal and unknown payment evidence',()=>{
  assert.equal(paymentCount(sub),1);
  assert.equal(paymentCount({...sub,paid_until:'2026-04-01T00:02Z'}),2);
  assert.equal(paymentCount({...sub,paid_until:'2026-03-14T00:00Z'}),null);
  assert.match(chargeLines({checked_at:new Date()},String)[0],/списаний нет/);
  assert.match(chargeLines({},String)[0],/Нет данных банка/);
});

test('all-time balance includes historical renewals, upgrades, purchases and one external payment',async()=>{
  const pool={query:async()=>({rows:[{...sub,paid_until:'2026-03-31T23:45Z'},
    {...sub,tier:'pro',amount_kop:117500},
    {kind:'upgrade',created_at:'2026-11-26',amount_kop:23500},
    {kind:'upgrade',created_at:'2026-12-13',amount_kop:46000},
    {kind:'order',cents:600,amount_kop:28200}]})};
  const result=await balanceReport(pool);
  assert.match(result,/Итого: \$125\.00/);
  assert.equal(await balanceReport(pool),result);
  assert.match(await balanceReport({query:async()=>({rows:[]})}),/Итого: \$49\.00/);
});

test('balance pages show payer and Kyiv periods separately from confirmation and keep totals',async()=>{
  const {balancePage}=require('../payment-report');
  const pool={query:async()=>({rows:[{...sub,email:'buyer@example.test',confirmed:'2026-02-02T10:00Z',paid_until:'2026-07-31T23:45Z'}]})};
  const first=await balancePage(pool);
  assert.match(first.text,/buyer@example\.test\nPro · продление №5/);
  assert.match(first.text,/01\.07\.2026, 02:45 — 01\.08\.2026, 02:45/);
  assert.equal(first.reply_markup.inline_keyboard[0].at(-1).callback_data,'balance:1');
  const last=await balancePage(pool,1);
  assert.match(last.text,/Подтверждение: 02\.02\.2026, 12:00/);
  for(const page of [first,last])assert.match(page.text,/Итого: \$139\.00/);
});

test('the payment ledger distinguishes old Ultra renewals from newly priced purchases', async () => {
  const result = await balanceReport({query:async()=>({rows:[
    {...sub,tier:'pro',amount_kop:115000},
    {...sub,tier:'pro',amount_kop:138000,cents:3000},
    {kind:'upgrade',amount_kop:69000,cents:1500},
  ]})});
  assert.ok(result.includes('Первые оплаты: $55.00'));
  assert.ok(result.includes('Доплаты за Ultra: $15.00'));
  assert.ok(result.includes('Итого: $119.00'));
});

test('the owner bot ledger counts a $20 Pro subscription and its $10 Ultra top-up at the recorded prices', async () => {
  const result = await balanceReport({query:async()=>({rows:[
    {...sub,amount_kop:69000,cents:1500},
    {...sub,amount_kop:92000,cents:2000},
    {kind:'upgrade',amount_kop:46000,cents:1000},
  ]})});
  assert.ok(result.includes('Первые оплаты: $35.00'));
  assert.ok(result.includes('Доплаты за Ultra: $10.00'));
  assert.ok(result.includes('Итого: $94.00'));
});
