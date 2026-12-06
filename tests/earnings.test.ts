import assert from 'node:assert/strict';
import test from 'node:test';
import { verifiedRevenue } from '../apps/registry/earnings.js';

test('legacy earnings require a successful exact-ID transfer, not a quote, fee or similarly sized payment',()=>{
  const id='0.0.9-123-456', payer='0.0.11', maker='0.0.12';
  const tx={transaction_id:id,name:'CRYPTOTRANSFER',result:'SUCCESS',nonce:0,scheduled:false,transfers:[
    {account:payer,amount:-50000000},{account:maker,amount:50000000},{account:'0.0.9',amount:-70},{account:'0.0.8',amount:70}
  ]};
  assert.equal(verifiedRevenue([tx],id,payer,maker),'50000000');
  for (const rows of [[{...tx,transaction_id:id+'1'}],[{...tx,result:'FAILED'}],[tx,tx],[{...tx,transfers:tx.transfers.slice(1)}]]) {
    assert.equal(verifiedRevenue(rows,id,payer,maker),undefined);
  }
  assert.equal(verifiedRevenue([tx],id,'0.0.9','0.0.8'),undefined);
});
