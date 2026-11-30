// Off-track alerts: every threshold in one place.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const REPEAT_FAIL_COUNT = 3;
export const REPEAT_FAIL_COUNT_WITH_PROGRESS = 6;
export const REPEAT_FAIL_PROGRESS_FILES = 2;
export const REPEAT_FAIL_WINDOW_MS = 20 * MINUTE;

export const CIRCLE_CALL_COUNT = 5;
export const CIRCLE_WINDOW_MS = 30 * MINUTE;
export const EDIT_LOOP_COUNT = 6;
export const EDIT_LOOP_WINDOW_MS = 10 * MINUTE;
export const EDIT_LOOP_MIN_FAILURES = 2;

export const STALL_QUIET_MS = 10 * MINUTE;
export const STALL_TOOL_MS = 30 * MINUTE;

export const TOKEN_TURN_ABSOLUTE = 2_000_000;
/** the turn's token rate is this many times the usual rate of the agent (or its room).. */
export const TOKEN_RATE_MULTIPLE = 5;
export const TOKEN_RATE_MIN_MS = 2 * MINUTE;
export const TOKEN_RATE_MIN_TOKENS = 400_000;
export const TOKEN_RATE_MIN_TURNS = 5;
export const TOKEN_RATE_FLOOR_PER_MIN = 30_000;
// A finished turn that burned tokens stays flagged this long (a new turn clears it sooner).
export const TOKEN_ALERT_LINGER_MS = 30 * MINUTE;
export const TOKEN_HISTORY_TURNS = 12;

export const OFF_TRACK_HISTORY = 80;
export const OFF_TRACK_TICK_MS = 30 * SECOND;

/** Tools that only keep house or wait */
export const POLLING_TOOLS: ReadonlySet<string> = new Set([
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'TaskOutput',
  'TaskStop',
  'ToolSearch',
  'Monitor',
  'ScheduleWakeup',
  'AskUserQuestion',
  'SendMessage',
  'EnterPlanMode',
  'ExitPlanMode',
]);

export const LONG_RUNNING_TOOLS: ReadonlySet<string> = new Set([
  'Task',
  'Agent',
  'TaskOutput',
  'Monitor',
  'ScheduleWakeup',
  'AskUserQuestion',
]);
