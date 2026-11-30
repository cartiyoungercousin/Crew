export function unpackedPath(path: string): string {
  // only a whole path segment named exactly "app.asar" counts (not "myapp.asar", not ".unpacked"
  // twice)
  return path.replace(/(^|[\\/])app\.asar(?=[\\/]|$)/, '$1app.asar.unpacked');
}

export function hookScriptPath(mainDir: string, name: string): string {
  const sep = mainDir.includes('\\') ? '\\' : '/';
  const dir = mainDir.replace(/[\\/]+$/, '');
  return unpackedPath(`${dir}${sep}hook${sep}${name}.js`);
}
