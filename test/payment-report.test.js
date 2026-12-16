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
