import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import sharp from 'sharp';
import { maker } from './server.mjs';

for (const variant of ['alpha', 'beta']) {
  test(`${variant}: ENS handshake, all three capabilities and declined briefs`, async t => {
    const name = `${variant}.hirepro.eth`;
    const host = `${variant}.example`;
    const server = maker(variant,name,host).listen(0,'127.0.0.1');
    t.after(() => new Promise(resolve => server.close(resolve)));
    await once(server,'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    // Use node:http: browser-style fetch implementations may silently discard Host overrides.
    const { request } = await import('node:http');
    const call = (path, body, hostname = host) => new Promise((resolve,reject) => {
      const req = request(url + path,{method:body ? 'POST' : 'GET',headers:{Host:hostname,'Content-Type':'application/json'}},res => {
        const chunks = [];
        res.on('data',x => chunks.push(x));
        res.on('end',() => resolve({status:res.statusCode, headers:res.headers, text:Buffer.concat(chunks).toString()}));
      });
      req.on('error',reject); req.end(body && JSON.stringify(body));
    });
    assert.equal((await call('/health',undefined,'unexpected.example')).status,403);
    assert.equal(JSON.parse((await call('/health')).text).name,name);
    for (const skill of ['research','notes','thumbnail']) {
      const brief = {task:'Describe polar ice',skill,maker:name};
      const bid = await call('/task/quote',brief);
      assert.equal(bid.status,200);
      assert.equal(bid.headers['hirepros-agent-name'],name);
      assert.equal(bid.headers['hirepros-price'],'0');
      const run = await call('/task',{...brief,page:{description:'Polar ice data.',content:'Polar ice reflects sunlight.'}, image:{ratio:'9:16'}});
      assert.equal(run.status,200);
      const out = JSON.parse(run.text);
      assert.deepEqual(out.fills,[]);
      if (skill === 'thumbnail') {
        const meta = await sharp(Buffer.from(out.image.base64,'base64')).metadata();
        assert.deepEqual([meta.format,meta.width,meta.height],['png',432,768]);
      } else assert.match(out.result,/Polar ice reflects sunlight/);
    }
    assert.equal((await call('/task/quote',{task:'edit',skill:'thumbnail',maker:name,image:{hasReference:true}})).status,204);
    assert.equal((await call('/task/quote',{task:'notes',skill:'notes',maker:'another.eth'})).status,204);
    assert.equal((await call('/task/quote',{task:'write',skill:'email',maker:name})).status,204);
    const research = await call('/task',{task:'Research this page',skill:'research',page:{headings:['Polar observations']}});
    assert.match(JSON.parse(research.text).result,/metadata only[\s\S]*Polar observations/);
  });
}

test('paid mode: quotes are x402 challenges and unpaid runs are rejected', async t => {
  // Deterministic facilitator discovery: only the /supported lookup is mocked;
  // the challenge construction itself is the real x402 library output.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url) === 'https://x402.org/facilitator/supported') {
      return new Response(JSON.stringify({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'hedera:testnet', extra: { feePayer: '0.0.9185802' } }] }));
    }
    return realFetch(url);
  };
  t.after(() => { globalThis.fetch = realFetch; });
  process.env.HEDERA_PAY_TO = '0.0.12345';
  process.env.HEDERA_PRICE_TINYBARS = '50000000';
  t.after(() => { delete process.env.HEDERA_PAY_TO; delete process.env.HEDERA_PRICE_TINYBARS; });
  const name = 'alpha.hirepro.eth', host = 'alpha.example';
  const server = maker('alpha', name, host).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const { request } = await import('node:http');
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = request(url + path, { method: 'POST', headers: { Host: host, 'Content-Type': 'application/json', ...headers } }, res => {
      const chunks = [];
      res.on('data', x => chunks.push(x));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  const brief = { task: 'Describe polar ice', skill: 'notes', maker: name };
  const quote = await call('/task/quote', brief);
  assert.equal(quote.status, 402);
  const { decodePaymentRequiredHeader } = await import('@x402/core/http');
  const challenge = decodePaymentRequiredHeader(quote.headers['payment-required']);
  assert.equal(challenge.resource.url, 'https://alpha.example/task');
  const [accept] = challenge.accepts;
  assert.equal(accept.scheme, 'exact');
  assert.equal(accept.network, 'hedera:testnet');
  assert.equal(accept.payTo, '0.0.12345');
  assert.equal(accept.amount, '50000000');
  assert.equal(accept.extra.feePayer, '0.0.9185802');
  // Unpaid execution is a challenge, never free work.
  const unpaid = await call('/task', brief);
  assert.equal(unpaid.status, 402);
  assert.ok(unpaid.headers['payment-required']);
  // A malformed payment signature is rejected, not executed.
  const garbage = await call('/task', brief, { 'payment-signature': 'not-a-payment' });
  assert.equal(garbage.status, 402);
  assert.match(JSON.parse(garbage.text).error, /payment/i);
});
