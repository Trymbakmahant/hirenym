import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import sharp from 'sharp';
import { maker } from './server.mjs';
import { formResult } from './form.mjs';

const formPage = { fields: [
  { id:'f_title',label:'Title',kind:'text',role:'title',maxLength:60 },
  { id:'f_description',label:'Description',kind:'textarea',role:'description',maxLength:100 },
  { id:'f_email',label:'Email',kind:'text',role:'other' },
] };

for (const label of ['alpha', 'beta', 'theta']) {
  test(`${label}: ENS handshake, all four capabilities and declined briefs`, async t => {
    const variant = label === 'beta' ? 'beta' : 'alpha';
    const name = `${label}.hirepro.eth`;
    const host = `${label}.example`;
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
    assert.ok(JSON.parse((await call('/health')).text).skills.includes('form'));
    for (const skill of ['research','notes','thumbnail','form']) {
      const brief = {task:'Write a title and description about polar ice',skill,maker:name,fieldCount:3};
      const bid = await call('/task/quote',brief);
      assert.equal(bid.status,200);
      assert.equal(bid.headers['hirepros-agent-name'],name);
      assert.equal(bid.headers['hirepros-price'],'0');
      const run = await call('/task',{...brief,page:{...formPage,description:'Polar ice data.',content:'Polar ice reflects sunlight.'}, image:{ratio:'9:16'}});
      assert.equal(run.status,200);
      const out = JSON.parse(run.text);
      if (skill === 'form') {
        assert.deepEqual(out.fills.map(fill => fill.fieldId), ['f_title','f_description']);
        assert.equal(out.fills[0].value,'Polar ice');
        assert.ok(out.fills[1].value.length <= 100);
        assert.match(out.result,/review/i);
      } else if (skill === 'thumbnail') {
        assert.deepEqual(out.fills,[]);
        const meta = await sharp(Buffer.from(out.image.base64,'base64')).metadata();
        assert.deepEqual([meta.format,meta.width,meta.height],['png',432,768]);
      } else assert.match(out.result,/Polar ice reflects sunlight/);
    }
    assert.equal((await call('/task/quote',{task:'edit',skill:'thumbnail',maker:name,image:{hasReference:true}})).status,204);
    assert.equal((await call('/task/quote',{task:'notes',skill:'notes',maker:'another.eth'})).status,204);
    assert.equal((await call('/task/quote',{task:'write',skill:'email',maker:name})).status,204);
    assert.equal((await call('/task/quote',{task:'fill form',skill:'form',maker:name,fieldCount:0})).status,204);
    const research = await call('/task',{task:'Research this page',skill:'research',page:{headings:['Polar observations']}});
    assert.match(JSON.parse(research.text).result,/metadata only[\s\S]*Polar observations/);
  });
}

test('form filling copies facts, maps options, and leaves unknown or ambiguous fields alone', () => {
  const field = (id,label,extra = {}) => ({id,label,kind:'text',role:'other',...extra});
  const page = {fields:[
    field('f_name','Name *'),
    field('f_category','Category',{kind:'select',options:[{value:'edu',label:'Education'},{value:'work',label:'Work'}]}),
    field('f_email','Email',{maxLength:5}),
    field('f_phone','Phone'),
    field('f_city','City'),
  ]};
  const result = formResult('Copy the attached document', page,
    'Name: Ada Lovelace\nCategory: Education\nEmail: ada@example.com\nCity: London\nCity: Paris');
  assert.deepEqual(result.fills,[{fieldId:'f_name',value:'Ada Lovelace'},{fieldId:'f_category',value:'edu'}]);
  assert.deepEqual(formResult('Name: Grace; Category: Work', page).fills,
    [{fieldId:'f_name',value:'Grace'},{fieldId:'f_category',value:'work'}]);
  assert.throws(() => formResult('Name: Ada', {fields:[field('f_name','Name'),field('f_name','Name')]}), /metadata/);
  assert.throws(() => formResult('Fill this form', {fields:[field('f_name','Name')]}), /No matching values/);
  assert.throws(() => formResult('Fill this form', {fields:[]}), /editable fields/);
});

test('paid mode: quotes are x402 challenges and unpaid runs are rejected', async t => {
  // Deterministic facilitator discovery: only the /supported lookup is mocked;
  // the challenge construction itself is the real x402 library output.
  const realFetch = globalThis.fetch;
  const paymentCalls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://x402.org/facilitator/supported') {
      return new Response(JSON.stringify({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'hedera:testnet', extra: { feePayer: '0.0.9185802' } }] }));
    }
    if (String(url).endsWith('/verify')) {
      paymentCalls.push('verify');
      return Response.json({isValid:true,payer:'0.0.555'});
    }
    if (String(url).endsWith('/settle')) {
      paymentCalls.push('settle');
      return Response.json({success:true,payer:'0.0.555',network:'hedera:testnet',transaction:'0.0.555@1700000000.123456789'});
    }
    return realFetch(url, init);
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
  const formBrief = {task:'Draft a title and description about HirePros',skill:'form',maker:name,fieldCount:3};
  assert.equal((await call('/task/quote',formBrief)).status,402);
  assert.equal((await call('/task',{...formBrief,page:formPage})).status,402);
  const { encodePaymentSignatureHeader, decodePaymentResponseHeader } = await import('@x402/core/http');
  const signature = encodePaymentSignatureHeader({x402Version:2,accepted:accept,payload:{transaction:'test-form-payment'}});
  const paidForm = await call('/task',{...formBrief,page:formPage},{'payment-signature':signature});
  assert.equal(paidForm.status,200);
  assert.equal(JSON.parse(paidForm.text).fills[0].value,'HirePros');
  assert.deepEqual(paymentCalls,['verify','settle']);
  assert.equal(decodePaymentResponseHeader(paidForm.headers['payment-response']).success,true);
  await call('/task',{...formBrief,page:formPage},{'payment-signature':signature});
  assert.deepEqual(paymentCalls,['verify','settle'],'retry does not charge twice');
  const invalidSignature = encodePaymentSignatureHeader({x402Version:2,accepted:accept,payload:{transaction:'empty-form-payment'}});
  assert.equal((await call('/task',{...formBrief,page:{fields:[]}},{'payment-signature':invalidSignature})).status,402);
  assert.deepEqual(paymentCalls,['verify','settle','verify'],'unfillable forms do not settle payment');
});
