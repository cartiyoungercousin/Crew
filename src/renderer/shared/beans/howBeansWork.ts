import { DAILY_GOAL, RULES, offeredAchievements } from '@shared/home/economy';
import { HOUSE_ENABLED } from '@shared/features';

export interface HowBeansWork {
  intro: string;
  earns: { heading: string; lines: string[] };
  boosts: { heading: string; lines: string[] };
  never: { heading: string; lines: string[] };
  spending: string;
}

export function howBeansWork(): HowBeansWork {
  const rewards = offeredAchievements(HOUSE_ENABLED).map((a) => a.reward);
  const seconds = RULES.approvalQuickWindowMs / 1000;
  return {
    intro:
      'Beans are the office’s thank-you for work that got done. They only come from things you started, and only when they finish well.',
    earns: {
      heading: 'What earns Beans',
      lines: [
        `A finished task: ${RULES.turnDone}, plus ${RULES.perFileWritten} for each file written (up to ${RULES.maxFilesCounted}) and ${RULES.perCommandOk} for each command that worked (up to ${RULES.maxCommandsCounted}).`,
        `Failing tests that start passing: ${RULES.testsGreen}.`,
        `A review you accept: ${RULES.reviewAccepted}.`,
        `A handoff that reaches a teammate: ${RULES.handoffDelivered}.`,
        `A workflow run that finishes: ${RULES.workflowDone}.`,
        `The first task of each day: ${RULES.dailyFirst}, plus ${RULES.streakStep} for each day in a row, up to ${RULES.streakMaxExtra} more.`,
        `Answering an agent’s request within ${seconds} seconds: ${RULES.approvalQuick}, up to ${RULES.approvalDailyCap} a day. Allow and Deny pay the same.`,
        `The daily goal, ${DAILY_GOAL.goal} finished tasks in a day: ${DAILY_GOAL.reward}, once a day.`,
        `Achievements: ${Math.min(...rewards)} to ${Math.max(...rewards)}, once each. They cover tasks, streaks, deliverables, teamwork and token totals; the Achievements tab shows progress.`,
      ],
    },
    boosts: {
      heading: 'Boosts and limits',
      lines: [
        `A cozy house adds up to ${Math.round(RULES.comfortBonusMax * 100)}% to what work pays.`,
        `After ${RULES.softCapTurns} finished tasks in a day, task rewards count half until midnight.`,
      ],
    },
    never: {
      heading: 'What never earns Beans',
      lines: [
        'Tokens as you use them, time, or how busy an agent looks. The coffee count is only a number; a token total pays a small thank-you only when it reaches a big round milestone, once.',
        'A task that stops early or ends in an error.',
        'Anything Crew starts on its own. It never starts work to earn Beans.',
        'Helpers finishing inside a task, or agents reading each other’s files.',
        'Hitting a usage limit or a guard rule.',
      ],
    },
    spending:
      'Spend Beans in Crew House on furniture, rooms and bigger homes, and on levels and decor for your office rooms. They never expire, and a purchase can never take you below zero.',
  };
}
