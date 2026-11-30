// The only database surface the rest of the app may use

export type SqlParams = readonly (string | number | bigint | null)[];

export interface Db {
  readonly driver: string;
  exec(sql: string): void;
  run(sql: string, params?: SqlParams): void;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): T[];
  getUserVersion(): number;
  setUserVersion(version: number): void;
  transaction<T>(fn: () => T): T;
  close(): void;
}
