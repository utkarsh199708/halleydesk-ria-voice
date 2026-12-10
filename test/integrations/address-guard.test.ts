import { describe, expect, it } from 'vitest';
import { blockedReason, isBlockedAddress } from '../../src/server/integrations/address-guard.js';

describe('address guard', () => {
  it.each([
    ['10.1.2.3', 'private'], ['172.16.0.1', 'private'], ['172.31.255.255', 'private'], ['192.168.1.1', 'private'],
    ['127.0.0.1', 'loopback'], ['127.8.9.10', 'loopback'], ['169.254.169.254', 'link-local'], ['169.254.1.1', 'link-local'],
    ['100.64.0.1', 'carrier-grade NAT'], ['100.100.100.200', 'carrier-grade NAT'], ['0.0.0.0', 'this network'],
    ['224.0.0.1', 'multicast'], ['239.255.255.250', 'multicast'], ['240.0.0.1', 'reserved'], ['255.255.255.255', 'broadcast'],
    ['192.0.2.10', 'documentation'], ['198.18.0.1', 'benchmarking'],
  ])('refuses IPv4 %s (%s)', (ip, why) => {
    expect(blockedReason(ip)).toBe(why);
  });

  it.each([
    ['::1', 'loopback'], ['::', 'this network'], ['fe80::1', 'link-local'], ['fe80::1%eth0', 'link-local'],
    ['fc00::1', 'unique-local'], ['fd00:ec2::254', 'unique-local'], ['ff02::1', 'multicast'], ['fec0::1', 'site-local'],
    ['2001:db8::1', 'documentation'], ['[::1]', 'loopback'],
  ])('refuses IPv6 %s (%s)', (ip, why) => {
    expect(blockedReason(ip)).toBe(why);
  });

  it.each([
    ['::ffff:127.0.0.1', 'loopback'], ['::ffff:7f00:1', 'loopback'], ['::ffff:169.254.169.254', 'link-local'],
    ['::ffff:a9fe:a9fe', 'link-local'], ['::ffff:10.0.0.1', 'private'], ['0:0:0:0:0:ffff:192.168.0.1', 'private'],
    ['::127.0.0.1', 'loopback'], ['64:ff9b::10.0.0.1', 'private'], ['2002:7f00:1::', 'loopback'], ['::ffff:0:127.0.0.1', 'loopback'],
  ])('judges IPv6 forms carrying IPv4 by the IPv4 address: %s', (ip, why) => {
    expect(blockedReason(ip)).toBe(why);
  });

  it.each(['93.184.216.34', '8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8', '64:ff9b::8.8.8.8'])(
    'allows the public address %s', (ip) => {
      expect(isBlockedAddress(ip)).toBe(false);
    });

  it('refuses what is not an address', () => {
    expect(blockedReason('example.com')).toBe('not an address');
    expect(blockedReason('1::2::3')).toBe('not an address');
  });
});
