import { describe, expect, it } from 'vitest';
import { hookScriptPath, unpackedPath } from './packagedPaths';

describe('unpackedPath', () => {
  it('points a path inside app.asar at app.asar.unpacked (Windows, with a space in the user name)', () => {
    expect(
      unpackedPath(
        'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\resources\\app.asar\\out\\main\\hook\\crewHook.js',
      ),
    ).toBe(
      'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\resources\\app.asar.unpacked\\out\\main\\hook\\crewHook.js',
    );
  });

  it('works for POSIX paths and for the archive path itself', () => {
    expect(unpackedPath('/Applications/Crew.app/Contents/Resources/app.asar/out/main/x.js')).toBe(
      '/Applications/Crew.app/Contents/Resources/app.asar.unpacked/out/main/x.js',
    );
    expect(unpackedPath('/opt/crew/resources/app.asar')).toBe(
      '/opt/crew/resources/app.asar.unpacked',
    );
  });

  it('leaves development paths and look-alikes alone', () => {
    expect(unpackedPath('C:\\Users\\me\\Crew\\out\\main\\hook\\crewHook.js')).toBe(
      'C:\\Users\\me\\Crew\\out\\main\\hook\\crewHook.js',
    );
    expect(unpackedPath('/home/me/myapp.asar/x.js')).toBe('/home/me/myapp.asar/x.js');
    expect(unpackedPath('/home/me/app.asar.unpacked/x.js')).toBe('/home/me/app.asar.unpacked/x.js');
  });
});

describe('hookScriptPath', () => {
  it('builds the hook bundle path next to the main bundle and unpacks it when packaged', () => {
    expect(hookScriptPath('C:\\Crew\\out\\main', 'crewHook')).toBe(
      'C:\\Crew\\out\\main\\hook\\crewHook.js',
    );
    expect(hookScriptPath('C:\\P F\\Crew\\resources\\app.asar\\out\\main', 'externalHook')).toBe(
      'C:\\P F\\Crew\\resources\\app.asar.unpacked\\out\\main\\hook\\externalHook.js',
    );
    expect(hookScriptPath('/opt/c/resources/app.asar/out/main/', 'crewHook')).toBe(
      '/opt/c/resources/app.asar.unpacked/out/main/hook/crewHook.js',
    );
  });
});
