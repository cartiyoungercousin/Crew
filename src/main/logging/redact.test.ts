import { describe, expect, it } from 'vitest';
import { MAX_LOG_LINE, redact, sanitizeForLog } from './redact';

describe('redact', () => {
  it('removes bearer values in any case', () => {
    expect(redact('Authorization: Bearer abcDEF123456.xyz')).not.toContain('abcDEF123456');
    expect(redact('sent bearer abcdefghijkl1234')).toBe('sent bearer [redacted]');
    expect(redact('header BEARER   Zm9vYmFyYmF6')).toBe('header BEARER [redacted]');
  });

  it('removes values next to secret-looking keys (plain, JSON and key=value)', () => {
    expect(redact('token=abc123')).toBe('token=[redacted]');
    expect(redact('{"api_key":"hunter2-value"}')).toBe('{"api_key":"[redacted]"}');
    expect(redact("password: 'p@ss'")).toBe("password: '[redacted]'");
    expect(redact('x-api-key: k_live_12345')).toBe('x-api-key: [redacted]');
    expect(redact('CREW_HOOK_TOKEN=deadbeef')).toBe('CREW_HOOK_TOKEN=[redacted]');
  });

  it('removes well known token shapes', () => {
    const samples = [
      'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWx',
      'sk-proj1234567890abcdefghijklmno',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'github_pat_11ABCDEFG0abcdefghijklm_nopqrstuvwxyz',
      'xoxb-1234567890-abcdefghij',
      'AKIAABCDEFGHIJKLMNOP',
      'AIzaSyA-abcdefghijklmnopqrstuvwxyz012345',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    ];
    for (const s of samples) {
      expect(redact(`error with ${s} in it`)).toBe('error with [redacted] in it');
    }
  });

  it('removes private key blocks', () => {
    const text = 'x -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY----- y';
    expect(redact(text)).toBe('x [redacted] y');
  });

  it('removes url secrets and credentials', () => {
    expect(redact('GET http://127.0.0.1:5000/x?token=abcd1234&a=1')).toBe(
      'GET http://127.0.0.1:5000/x?token=[redacted]&a=1',
    );
    expect(redact('https://user:s3cret@example.com/path')).toBe(
      'https://[redacted]@example.com/path',
    );
  });

  it('removes long random runs but keeps ids and ordinary paths', () => {
    const hex = `${'a'.repeat(31)}9${'f'.repeat(32)}`;
    expect(redact(`value ${hex} end`)).toBe('value [redacted] end');
    expect(redact('Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWprbG1ubw')).toBe('[redacted]');
    const uuid = '3f2b8c1e-9d4a-4b7e-8a61-0c5d2e7f9a10';
    expect(redact(`agent ${uuid} turn ${uuid}`)).toBe(`agent ${uuid} turn ${uuid}`);
    const path = 'C:\\Users\\me\\Documents\\Crew\\out\\main\\hook\\crewHook.js';
    expect(redact(`spawn ${path} failed`)).toBe(`spawn ${path} failed`);
    expect(redact('renderer process gone: crashed (exit code 133)')).toBe(
      'renderer process gone: crashed (exit code 133)',
    );
  });

  it('is safe to apply twice', () => {
    const once = redact('Bearer abcdefghij1234 token=xyz98765');
    expect(redact(once)).toBe(once);
  });
});

describe('sanitizeForLog', () => {
  it('puts a multi-line message on one line', () => {
    expect(sanitizeForLog('Error: boom\n    at x (file.js:1:1)\r\n    at y')).toBe(
      'Error: boom |     at x (file.js:1:1) |     at y',
    );
  });

  it('cuts very long text and says how much was cut', () => {
    const out = sanitizeForLog('x '.repeat(5000));
    expect(out.length).toBeLessThan(MAX_LOG_LINE + 60);
    expect(out).toMatch(/\[cut \d+ chars\]$/);
  });

  it('redacts before cutting', () => {
    expect(sanitizeForLog('Bearer abcdefghijklmnop')).toBe('Bearer [redacted]');
  });
});
