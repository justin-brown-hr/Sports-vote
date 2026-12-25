import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPrivate, ownAddresses } from '../src/addresses.js';

test('public internet addresses are recognized', () => {
  for (const address of ['10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.1.5', '100.64.0.1']) {
    assert.ok(isPrivate(address), address);
  }
  for (const address of ['203.0.113.7', '172.32.0.1', '192.169.1.1', '100.128.0.1', '8.8.8.8']) {
    assert.ok(!isPrivate(address), address);
  }
});

test('only addresses that other PCs can use are listed', () => {
  const ipv4 = (address, internal = false) => ({ address, family: 'IPv4', internal });
  const interfaces = {
    lo: [ipv4('127.0.0.1', true)],
    eth0: [ipv4('192.168.1.5'), { address: 'fe80::1', family: 'IPv6', internal: false }],
    docker0: [ipv4('172.17.0.1')],
    'br-4f2a': [ipv4('172.18.0.1')],
  };
  assert.deepEqual(ownAddresses(interfaces), ['192.168.1.5']);
});
