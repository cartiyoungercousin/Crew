import type { CheckOutput, StepKind, StepOutputsView } from '@shared/workflow';

export interface StepOutputs extends StepOutputsView {
  reply?: string;
}

export interface ContextEntry {
  name: string;
  kind: StepKind;
  outputs: StepOutputs;
}

export function diffStatText(stat: { files: number; added: number; removed: number }): string {
  return `${stat.files} ${stat.files === 1 ? 'file' : 'files'}, +${stat.added} -${stat.removed}`;
}

const checkValues = (c: CheckOutput): Record<string, string> => ({
  'check.exitCode': String(c.exitCode),
  'check.passed': c.passed ? 'true' : 'false',
  'check.tail': c.tail,
});

export function flattenOutputs(o: StepOutputs): Record<string, string> {
  const out: Record<string, string> = {};
  if (o.reply !== undefined) out.reply = o.reply;
  if (o.filesChanged !== undefined) out.filesChanged = o.filesChanged.join('\n');
  if (o.diff !== undefined) out.diff = o.diff;
  if (o.diffStat !== undefined) out.diffStat = diffStatText(o.diffStat);
  if (o.check !== undefined) Object.assign(out, checkValues(o.check));
  if (o.gate !== undefined) {
    out['gate.decision'] = o.gate.decision;
    out['gate.note'] = o.gate.note;
  }
  if (o.picked !== undefined) {
    out['picked.agent'] = o.picked.agent;
    out['picked.branch'] = o.picked.branch;
  }
  if (o.loop !== undefined) out['loop.count'] = String(o.loop.count);
  return out;
}

export interface ValueArgs {
  input: string;
  previousResult: string;
  previousAgent: string;
  stepNumber: number;
  date: string;
  recap: string;
  run: { id: string; input: string; startedAt: string };
  roomName: string;
  /** What fired the run, `{trigger.<key>}` */
  trigger: Readonly<Record<string, string>>;
  // Every finished step instance so far, in execution order (later ones win for the shorthand
  // names)
  entries: readonly ContextEntry[];
}

export function templateValues(args: ValueArgs): Record<string, string> {
  const values: Record<string, string> = {
    input: args.input,
    previousResult: args.previousResult,
    previousAgent: args.previousAgent,
    stepNumber: String(args.stepNumber),
    date: args.date,
    recap: args.recap,
    'run.id': args.run.id,
    'run.input': args.run.input,
    'run.startedAt': args.run.startedAt,
    'room.name': args.roomName,
  };
  for (const [key, value] of Object.entries(args.trigger)) values[`trigger.${key}`] = value;
  for (const entry of args.entries) {
    for (const [output, text] of Object.entries(flattenOutputs(entry.outputs))) {
      values[output] = text; // the shorthand: the latest step that made it
      values[`steps.${entry.name}.${output}`] = text;
    }
  }
  return values;
}
