import { describe, expect, it } from 'vitest';
import { allowPermission, isOwnPage, type OwnPages } from './permissions';

const prod: OwnPages = { fileRoot: 'file:///C:/app/out/renderer/', devOrigin: null };
const dev: OwnPages = { fileRoot: null, devOrigin: 'http://localhost:5173' };
const office = 'file:///C:/app/out/renderer/office/index.html';

describe('isOwnPage', () => {
  it('accepts the built renderer folder and the dev server origin only', () => {
    expect(isOwnPage(office, prod)).toBe(true);
    expect(isOwnPage('file:///C:/other/evil.html', prod)).toBe(false);
    expect(isOwnPage('https://example.com/', prod)).toBe(false);
    expect(isOwnPage('http://localhost:5173/office/index.html', dev)).toBe(true);
    expect(isOwnPage('http://localhost:9999/', dev)).toBe(false);
    expect(isOwnPage('http://localhost:5173.evil.com/', dev)).toBe(false);
    expect(isOwnPage(undefined, prod)).toBe(false);
    expect(isOwnPage('not a url', dev)).toBe(false);
  });
});

describe('allowPermission', () => {
  it('allows an audio-only microphone request from our own page', () => {
    expect(allowPermission('media', { requestingUrl: office, mediaTypes: ['audio'] }, prod)).toBe(
      true,
    );
    expect(
      allowPermission(
        'media',
        { requestingUrl: 'http://localhost:5173/office/', mediaTypes: ['audio'] },
        dev,
      ),
    ).toBe(true);
    expect(allowPermission('media', { requestingUrl: office, mediaType: 'audio' }, prod)).toBe(
      true,
    );
  });

  it('denies the camera, camera + mic and unknown media', () => {
    expect(allowPermission('media', { requestingUrl: office, mediaTypes: ['video'] }, prod)).toBe(
      false,
    );
    expect(
      allowPermission('media', { requestingUrl: office, mediaTypes: ['audio', 'video'] }, prod),
    ).toBe(false);
    expect(allowPermission('media', { requestingUrl: office, mediaTypes: [] }, prod)).toBe(false);
    expect(allowPermission('media', { requestingUrl: office, mediaType: 'video' }, prod)).toBe(
      false,
    );
    expect(allowPermission('media', { requestingUrl: office }, prod)).toBe(false);
  });

  it('allows a clipboard write from our own top-level page only', () => {
    expect(allowPermission('clipboard-sanitized-write', { requestingUrl: office }, prod)).toBe(
      true,
    );
    expect(
      allowPermission(
        'clipboard-sanitized-write',
        { requestingUrl: office, isMainFrame: false },
        prod,
      ),
    ).toBe(false);
    expect(
      allowPermission('clipboard-sanitized-write', { requestingUrl: 'https://example.com/' }, prod),
    ).toBe(false);
  });

  it('denies every other permission, even from our own page', () => {
    for (const p of [
      'notifications',
      'geolocation',
      'display-capture',
      'clipboard-read',
      'midi',
      'openExternal',
      'fullscreen',
      'pointerLock',
      'hid',
      'serial',
      'usb',
      'unknown',
    ]) {
      expect(allowPermission(p, { requestingUrl: office, mediaTypes: ['audio'] }, prod), p).toBe(
        false,
      );
    }
  });

  it('denies the microphone to pages that are not ours and to sub-frames', () => {
    expect(
      allowPermission(
        'media',
        { requestingUrl: 'https://example.com/', mediaTypes: ['audio'] },
        prod,
      ),
    ).toBe(false);
    expect(
      allowPermission(
        'media',
        { requestingUrl: office, mediaTypes: ['audio'], isMainFrame: false },
        prod,
      ),
    ).toBe(false);
  });
});
