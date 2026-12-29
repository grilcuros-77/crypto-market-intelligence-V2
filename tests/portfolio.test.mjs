import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePortfolio, parseQuantity, validHoldings } from '../web/app/portfolio-math.ts';
const ref = p => ({ price_eur:p, observed_at_utc:'2026-01-01T00:00:00Z' });
const market = [
  { symbol:'ETH',price_eur:120,eur_reference_prices:{'1':ref(100),'7':ref(110),'30':ref(80)} },
  { symbol:'AVAX',price_eur:5,eur_reference_prices:{'1':ref(10),'7':ref(4),'30':ref(4)} },
];
test('fixed-quantity EUR performance and allocation',()=>{
  const p=calculatePortfolio(market,{BTC:0,ETH:1,AVAX:10});
  assert.equal(p.total,170);
  assert.equal(p.performance[0].delta,-30);
  assert.equal(p.performance[0].percent,-15);
  assert.equal(p.performance[1].delta,20);
  assert.equal(p.performance[2].delta,50);
  assert.equal(p.positions[1].allocation,120/170*100);
});
test('unknown prices do not become zero',()=>{
  const p=calculatePortfolio(market,{BTC:1,ETH:1,AVAX:0});
  assert.equal(p.total,null);
  assert.equal(p.performance[0].delta,null);
  assert.equal(calculatePortfolio(market,{BTC:0,ETH:0,AVAX:0}).performance[0].percent,null);
  const old=calculatePortfolio([{symbol:'ETH',price_eur:120}],{BTC:0,ETH:1,AVAX:0});
  assert.equal(old.total,120);
  assert.equal(old.performance[0].percent,null);
});
test('decimal comma and persistence validation',()=>{
  assert.equal(parseQuantity('1,25'),1.25);
  assert.equal(parseQuantity('0.875'),0.875);
  for (const bad of ['-2','Infinity','1,000.2','2e5','a']) assert.equal(parseQuantity(bad),null);
  assert.equal(validHoldings({BTC:0,ETH:1,AVAX:10}),true);
  assert.equal(validHoldings({BTC:0,ETH:-1,AVAX:10}),false);
});
