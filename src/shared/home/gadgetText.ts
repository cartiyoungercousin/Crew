// Tips about Crew itself, one per book pulled from the library shelves.
export const CREW_TIPS: readonly string[] = [
  'Press N anywhere in the house to open the board: every agent, what they are doing and who needs you first.',
  'An agent with a "!" over their head is waiting for you. Walk up and press E to see exactly what they want to do, then Allow or Deny.',
  'Press T to chat with an agent from right here, without going back to the office.',
  'Tab shows the map of your house: every floor, every room, and where each agent is right now.',
  'Press B for build mode: pick furniture up, move it, and turn it with R.',
  'Press P to open the shop. Beans come from your agents finishing real work, never from money.',
  'Comfort goes up with variety: three different chairs are worth more than three of the same one.',
  'Desks and tables are work spots. Add more and your agents spread out instead of queueing for a seat.',
  'V switches between first and third person. Q opens the emote wheel.',
  'Press H for the House panel: the next tier, the rooms you can add, and what each costs.',
  'Agents take breaks at the pool table, the console and the reading nook when they are idle. Leisure stations make a home feel lived in.',
  'The house never starts work on its own. Everything an agent does still comes from you, in the chat or the office.',
  'Lamps come on by themselves in the evening. Press E on a floor lamp to switch it yourself.',
  'Water the plants with the watering can (press 2): a cared-for plant grows a new crown of leaves.',
  'Press F to answer the prompt on screen, like an agent asking for your OK, without walking over.',
];

export const SNACKS: readonly string[] = [
  'a cold lemonade',
  'a slice of cheesecake',
  'a bowl of grapes',
  'a strawberry yogurt',
  'leftover pizza',
  'a sparkling water',
  'a chocolate pudding',
  'a handful of cherry tomatoes',
  'an iced coffee',
  'a wedge of watermelon',
];

export const PIANO_TUNES: readonly { name: string; notes: [number, number][] }[] = [
  {
    name: 'a little waltz',
    notes: [
      [67, 1],
      [72, 1],
      [76, 1],
      [74, 2],
      [72, 1],
      [71, 1],
      [72, 1],
      [74, 3],
    ],
  },
  {
    name: 'a lullaby',
    notes: [
      [64, 1],
      [64, 1],
      [67, 2],
      [64, 1],
      [64, 1],
      [67, 2],
      [64, 1],
      [67, 1],
      [72, 2],
      [71, 2],
    ],
  },
  {
    name: 'a jazzy lick',
    notes: [
      [62, 0.5],
      [65, 0.5],
      [69, 0.5],
      [72, 1],
      [71, 0.5],
      [69, 0.5],
      [67, 1],
      [65, 2],
    ],
  },
];

// A pick from `list` that differs from the previous pick when it can (a seeded `rand` in 0..1).
export function pickFresh<T>(list: readonly T[], last: T | null, rand: number): T {
  if (list.length === 0) throw new Error('empty list');
  if (list.length === 1) return list[0] as T;
  let i = Math.floor(rand * list.length) % list.length;
  if (list[i] === last) i = (i + 1) % list.length;
  return list[i] as T;
}

// "4:12 pm" from a Date.
export function clockWords(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
