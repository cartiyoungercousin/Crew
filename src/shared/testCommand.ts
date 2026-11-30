// Is this shell command a test run?

// most characters of a configured test command (also the settings validator's limit).
export const MAX_TEST_COMMAND_LENGTH = 200;

/** Auto-detected test runners, matched against the command with quoted text removed */
const AUTO_PATTERNS: readonly RegExp[] = [
  /\bnpm\s+(?:run\s+)?(?:test|t)\b/i,
  /\b(?:pnpm|yarn|bun)\s+(?:run\s+)?test\b/i,
  /\bnpx\s+(?:--?\w+\s+)*(?:vitest|jest)\b/i,
  /(?:^|[\s;&|(])(?:vitest|jest)(?=\s|$)/i,
  /(?:^|[\s;&|(])pytest(?=\s|$)/i,
  /\bpython3?\s+-m\s+(?:pytest|unittest)\b/i,
  /\bcargo\s+(?:test|nextest)\b/i,
  /\bgo\s+test\b/i,
  /\bdotnet\s+test\b/i,
];

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

// The command with the contents of '...' and "..." removed ("git commit -m 'fix go test'").
function withoutQuotedText(command: string): string {
  return command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, ' ');
}

export function isTestCommand(command: string, configured = ''): boolean {
  const custom = collapse(configured);
  if (custom !== '') return collapse(command).includes(custom);
  const plain = withoutQuotedText(command);
  return AUTO_PATTERNS.some((pattern) => pattern.test(plain));
}
