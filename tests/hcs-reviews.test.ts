import test from 'node:test';
import assert from 'node:assert/strict';
import { namehash } from 'viem';
import { publishHcsReview, reviewMessage } from '../apps/registry/hcs-reviews.js';
import type { PgDirectory } from '../apps/registry/postgres.js';

test('retry recovers the original HCS review only for the exact topic and message', async t=>{
  const before = {...process.env};
  Object.assign(process.env,{HEDERA_AUDIT_ACCOUNT:'0.0.123',HEDERA_HCS_TOPIC:'0.0.456',HEDERA_AUDIT_KEY:'unused-on-recovery'});
  t.after(()=>{for (const k of ['HEDERA_AUDIT_ACCOUNT','HEDERA_HCS_TOPIC','HEDERA_AUDIT_KEY']) {
    if (before[k]===undefined) delete process.env[k]; else process.env[k]=before[k];
  }});
  const id='finished-job', name='beta.hirepro.eth', txId='0.0.123@123456.000000789';
  const message=reviewMessage(id,name,'accept');
  assert.equal(JSON.parse(message).node,namehash(name));
  assert.equal(message.includes(id),false);
  let confirmed=0, topic='0.0.999';
  const db = {reserveHcsReview:async()=>({name,tx_id:txId,topic:'0.0.456',fresh:false}),
    confirmHcsReview:async(job:string,tx:string,seq:string)=>{assert.deepEqual([job,tx,seq],[id,txId,'7']);confirmed++;}} as unknown as PgDirectory;
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    if(url.endsWith('/transactions/0.0.123-123456-000000789')) return Response.json({transactions:[{result:'SUCCESS',consensus_timestamp:'123456.000000790'}]});
    assert.ok(url.endsWith('/topics/messages/123456.000000790'));
    return Response.json({topic_id:topic,sequence_number:7,message:Buffer.from(message).toString('base64')});
  });
  await assert.rejects(publishHcsReview(db,'owner',id,'accept'),/not confirmed/);
  topic='0.0.456';
  await assert.rejects(publishHcsReview(db,'owner',id,'reject'),/not confirmed/);
  assert.equal(confirmed,0);
  assert.deepEqual(await publishHcsReview(db,'owner',id,'accept'),{network:'hedera:testnet',topic,txId,sequence:'7'});
  assert.equal(confirmed,1);
});
