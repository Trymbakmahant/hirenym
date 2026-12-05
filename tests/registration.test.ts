import assert from 'node:assert/strict';
import test from 'node:test';
import { agentName, webDestination } from '../sponsors/ensv2.js';

test('equivalent names share a directory key; URLs are not ENS names', () => {
  assert.equal(agentName('Creator.HIREPROS.eth'), 'creator.hirepros.eth');
  assert.throws(() => agentName('https://maker.example'));
});

test('maker links reject scripts, plaintext and disguised credentials', () => {
  assert.equal(webDestination('https://maker.example/creator'), 'https://maker.example/creator');
  for (const endpoint of ['javascript:alert(1)', 'http://maker.example', 'https://trusted.example@elsewhere.example']) {
    assert.throws(() => webDestination(endpoint));
  }
});
