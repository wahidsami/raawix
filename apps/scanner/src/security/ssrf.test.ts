import { describe, it, expect } from 'vitest';
import { validateUrl, isPrivateIPv4, isPrivateIPv6, isPrivateIp } from './ssrf.js';

describe('Mission 04.1 — Hardened SSRF & Crawler Network Policy', () => {
  const standardPorts = [80, 443];

  describe('IPv4 Private & Reserved Address Range Detection', () => {
    it('detects standard RFC 1918 private IPv4 ranges', () => {
      expect(isPrivateIPv4('10.0.0.1')).toBe(true);
      expect(isPrivateIPv4('10.255.255.255')).toBe(true);
      expect(isPrivateIPv4('172.16.0.1')).toBe(true);
      expect(isPrivateIPv4('172.31.255.255')).toBe(true);
      expect(isPrivateIPv4('192.168.1.1')).toBe(true);
      expect(isPrivateIPv4('192.168.255.255')).toBe(true);
    });

    it('detects loopback and current network addresses', () => {
      expect(isPrivateIPv4('127.0.0.1')).toBe(true);
      expect(isPrivateIPv4('127.255.255.255')).toBe(true);
      expect(isPrivateIPv4('0.0.0.0')).toBe(true);
      expect(isPrivateIPv4('0.255.255.255')).toBe(true);
    });

    it('detects link-local and cloud metadata endpoints (169.254.0.0/16)', () => {
      expect(isPrivateIPv4('169.254.169.254')).toBe(true); // AWS / GCP / Azure metadata
      expect(isPrivateIPv4('169.254.0.1')).toBe(true);
      expect(isPrivateIPv4('169.254.255.255')).toBe(true);
    });

    it('detects CGNAT, multicast, reserved, and broadcast addresses', () => {
      expect(isPrivateIPv4('100.64.0.1')).toBe(true); // Carrier-Grade NAT
      expect(isPrivateIPv4('224.0.0.1')).toBe(true); // Multicast
      expect(isPrivateIPv4('240.0.0.1')).toBe(true); // Reserved
      expect(isPrivateIPv4('255.255.255.255')).toBe(true); // Broadcast
    });

    it('correctly identifies valid public IPv4 addresses as non-private', () => {
      expect(isPrivateIPv4('8.8.8.8')).toBe(false);
      expect(isPrivateIPv4('1.1.1.1')).toBe(false);
      expect(isPrivateIPv4('93.184.216.34')).toBe(false); // example.com
    });
  });

  describe('IPv6 Private, ULA, Link-Local, and Mapped Address Detection', () => {
    it('detects IPv6 loopback and unspecified addresses', () => {
      expect(isPrivateIPv6('::1')).toBe(true);
      expect(isPrivateIPv6('::')).toBe(true);
      expect(isPrivateIPv6('[::1]')).toBe(true);
    });

    it('detects Unique Local Addresses (fc00::/7)', () => {
      expect(isPrivateIPv6('fc00::1')).toBe(true);
      expect(isPrivateIPv6('fd00::1')).toBe(true);
      expect(isPrivateIPv6('fd12:3456:789a::1')).toBe(true);
      expect(isPrivateIPv6('fd00:ec2::254')).toBe(true); // AWS IPv6 metadata
    });

    it('detects IPv6 link-local addresses (fe80::/10)', () => {
      expect(isPrivateIPv6('fe80::1')).toBe(true);
      expect(isPrivateIPv6('fe90::1')).toBe(true);
      expect(isPrivateIPv6('fea0::1')).toBe(true);
      expect(isPrivateIPv6('febf::ffff')).toBe(true);
    });

    it('detects IPv4-mapped IPv6 addresses (::ffff:0:0/96)', () => {
      expect(isPrivateIPv6('::ffff:127.0.0.1')).toBe(true);
      expect(isPrivateIPv6('::ffff:169.254.169.254')).toBe(true);
      expect(isPrivateIPv6('::ffff:10.0.0.1')).toBe(true);
      expect(isPrivateIPv6('::ffff:192.168.1.100')).toBe(true);
      // Public IPv4 mapped into IPv6 should be non-private
      expect(isPrivateIPv6('::ffff:8.8.8.8')).toBe(false);
    });

    it('detects NAT64 well-known mapped addresses (64:ff9b::/96)', () => {
      expect(isPrivateIPv6('64:ff9b::127.0.0.1')).toBe(true);
      expect(isPrivateIPv6('64:ff9b::169.254.169.254')).toBe(true);
      expect(isPrivateIPv6('64:ff9b::8.8.8.8')).toBe(false);
    });

    it('detects IPv6 multicast addresses (ff00::/8)', () => {
      expect(isPrivateIPv6('ff02::1')).toBe(true);
      expect(isPrivateIPv6('ff05::2')).toBe(true);
    });
  });

  describe('Full URL Validation and Scheme/Port Restrictions', () => {
    it('allows valid public HTTP and HTTPS URLs', async () => {
      await expect(validateUrl('http://example.com', standardPorts)).resolves.not.toThrow();
      await expect(validateUrl('https://example.com', standardPorts)).resolves.not.toThrow();
      await expect(validateUrl('https://example.com:443', standardPorts)).resolves.not.toThrow();
      await expect(validateUrl('http://example.com:80', standardPorts)).resolves.not.toThrow();
    });

    it('rejects unauthorized protocols', async () => {
      await expect(validateUrl('file:///etc/passwd', standardPorts)).rejects.toThrow(/Protocol file: is not allowed/);
      await expect(validateUrl('ftp://example.com', standardPorts)).rejects.toThrow(/Protocol ftp: is not allowed/);
      await expect(validateUrl('gopher://example.com', standardPorts)).rejects.toThrow(/Protocol gopher: is not allowed/);
      await expect(validateUrl('ws://example.com', standardPorts)).rejects.toThrow(/Protocol ws: is not allowed/);
    });

    it('rejects non-standard ports when port restriction is active', async () => {
      await expect(validateUrl('http://example.com:8080', standardPorts)).rejects.toThrow(/Port 8080 is not allowed/);
      await expect(validateUrl('http://example.com:22', standardPorts)).rejects.toThrow(/Port 22 is not allowed/);
      await expect(validateUrl('http://example.com:5432', standardPorts)).rejects.toThrow(/Port 5432 is not allowed/);
      await expect(validateUrl('http://example.com:6379', standardPorts)).rejects.toThrow(/Port 6379 is not allowed/);
    });

    it('strictly rejects Cloud Metadata endpoint (169.254.169.254)', async () => {
      await expect(validateUrl('http://169.254.169.254/latest/meta-data/', standardPorts)).rejects.toThrow(
        /Private or reserved IP address 169.254.169.254 is not allowed/
      );
    });

    it('strictly rejects localhost, 127.0.0.1, 0.0.0.0, and loopback variations', async () => {
      await expect(validateUrl('http://localhost', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://localhost:80', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://127.0.0.1', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://127.0.0.2', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://0.0.0.0', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://test.localhost', standardPorts)).rejects.toThrow();
    });

    it('strictly rejects IPv6 loopback and private literals in URLs', async () => {
      await expect(validateUrl('http://[::1]', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://[::1]:80', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://[::]', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://[fc00::1]', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://[fe80::1]', standardPorts)).rejects.toThrow();
      await expect(validateUrl('http://[::ffff:169.254.169.254]', standardPorts)).rejects.toThrow();
    });
  });
});
