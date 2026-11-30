import { open, readdir, stat } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';

export interface AgentDefinition {
  name: string;
  description: string;
}

const MAX_FILES = 100;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_LEVELS_UP = 4;

export function parseFrontmatter(text: string): AgentDefinition | null {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end < 0) return null;
  const values = new Map<string, string>();
  for (let i = 1; i < end; i++) {
    const match = (lines[i] as string).match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = (match[1] as string).toLowerCase();
    let value = (match[2] as string).trim();
    if (/^[>|][+-]?$/.test(value)) {
      const parts: string[] = [];
      while (i + 1 < end && /^\s+\S|^\s*$/.test(lines[i + 1] as string)) {
        i++;
        parts.push((lines[i] as string).trim());
      }
      value = parts.join(' ').trim();
    } else if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, ' ').replace(/\\"/g, '"');
    }
    values.set(key, value.replace(/\s+/g, ' ').trim());
  }
  const name = values.get('name');
  if (!name) return null;
  const description = values.get('description') ?? '';
  return {
    name: name.slice(0, 80),
    description: description.length > 200 ? description.slice(0, 199).trimEnd() + '…' : description,
  };
}

interface Cached {
  mtimeMs: number;
  def: AgentDefinition | null;
}

export class AgentDefinitions {
  private readonly cache = new Map<string, Cached>();

  // `<config>/agents` is the user's own folder of definitions.
  constructor(private readonly configDir: string) {}

  // The definition named `type` as the session's folder sees it (the project's wins over the
  // user's), or null
  async lookup(cwd: string, type: string): Promise<AgentDefinition | null> {
    const wanted = type.trim().toLowerCase();
    if (wanted === '') return null;
    const folders = [...(await this.projectAgentFolders(cwd)), join(this.configDir, 'agents')];
    for (const folder of folders) {
      for (const def of await this.definitionsIn(folder)) {
        if (def.name.toLowerCase() === wanted) return def;
      }
    }
    return null;
  }

  private async projectAgentFolders(cwd: string): Promise<string[]> {
    const out: string[] = [];
    let dir = cwd;
    for (let level = 0; level <= MAX_LEVELS_UP; level++) {
      const candidate = join(dir, '.claude', 'agents');
      try {
        if ((await stat(candidate)).isDirectory()) out.push(candidate);
      } catch {
        // none here
      }
      const up = dirname(dir);
      if (up === dir || parse(dir).root === dir) break;
      dir = up;
    }
    return out;
  }

  private async definitionsIn(folder: string): Promise<AgentDefinition[]> {
    let names: string[];
    try {
      names = (await readdir(folder))
        .filter((n) => n.toLowerCase().endsWith('.md'))
        .slice(0, MAX_FILES);
    } catch {
      return [];
    }
    const defs: AgentDefinition[] = [];
    for (const name of names) {
      const path = join(folder, name);
      try {
        const st = await stat(path);
        if (!st.isFile() || st.size > MAX_FILE_BYTES) continue;
        const cached = this.cache.get(path);
        if (cached && cached.mtimeMs === st.mtimeMs) {
          if (cached.def) defs.push(cached.def);
          continue;
        }
        const def = parseFrontmatter(await readText(path, st.size));
        this.cache.set(path, { mtimeMs: st.mtimeMs, def });
        if (def) defs.push(def);
      } catch {
        // unreadable: skip
      }
    }
    return defs;
  }
}

async function readText(path: string, size: number): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(size, MAX_FILE_BYTES));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}
