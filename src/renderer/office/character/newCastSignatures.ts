import type { SignatureMove } from '@shared/character';

export const NEW_CAST_SIGNATURES: Readonly<
  Record<'jonah' | 'priya' | 'gus' | 'mei' | 'dog', readonly SignatureMove[]>
> = {
  jonah: [
    {
      id: 'hoodString',
      label: 'Tugging the hoodie string',
      ref: 'proc:sig.jonah.hoodString',
      states: ['think', 'read', 'type'],
      weight: 1,
    },
    {
      id: 'headphoneBob',
      label: 'Nodding to headphones',
      ref: 'proc:sig.jonah.headphoneBob',
      states: ['idle', 'type'],
      weight: 1,
    },
    {
      id: 'chillFistPump',
      label: 'A calm fist pump',
      ref: 'proc:sig.jonah.chillFistPump',
      states: ['celebrate'],
      weight: 1.5,
    },
  ],
  priya: [
    {
      id: 'tuckHair',
      label: 'Tucking her hair back',
      ref: 'proc:sig.priya.tuckHair',
      states: ['idle', 'think', 'read'],
      weight: 1,
    },
    {
      id: 'cuffs',
      label: 'Straightening her cuffs',
      ref: 'proc:sig.priya.cuffs',
      states: ['idle', 'type'],
      weight: 1,
    },
    {
      id: 'letsGo',
      label: 'Two quick claps',
      ref: 'proc:sig.priya.letsGo',
      states: ['celebrate'],
      weight: 1.5,
    },
  ],
  gus: [
    {
      id: 'strokeBeard',
      label: 'Stroking his beard',
      ref: 'proc:sig.gus.strokeBeard',
      states: ['think', 'read'],
      weight: 1,
    },
    {
      id: 'checkWatch',
      label: 'Checking his watch',
      ref: 'proc:sig.gus.checkWatch',
      states: ['idle', 'type'],
      weight: 1,
    },
    {
      id: 'knowingNod',
      label: 'A knowing nod',
      ref: 'proc:sig.gus.knowingNod',
      states: ['celebrate'],
      weight: 1.5,
    },
  ],
  mei: [
    {
      id: 'templeTap',
      label: 'Tapping her temple',
      ref: 'proc:sig.mei.templeTap',
      states: ['think', 'read'],
      weight: 1,
    },
    {
      id: 'countFingers',
      label: 'Counting on her fingers',
      ref: 'proc:sig.mei.countFingers',
      states: ['think', 'type'],
      weight: 1,
    },
    {
      id: 'victoryWiggle',
      label: 'A tiny victory wiggle',
      ref: 'proc:sig.mei.victoryWiggle',
      states: ['celebrate'],
      weight: 1.5,
    },
  ],
  dog: [
    {
      id: 'tiltHead',
      label: 'Tilting the head',
      ref: 'proc:sig.dog.tiltHead',
      states: ['idle', 'read', 'think'],
      weight: 1,
    },
    {
      id: 'offerPaw',
      label: 'Offering a paw',
      ref: 'proc:sig.dog.offerPaw',
      states: ['idle'],
      weight: 0.8,
    },
    {
      id: 'shakeOff',
      label: 'Shaking it all off',
      ref: 'proc:sig.dog.shakeOff',
      states: ['idle', 'celebrate'],
      weight: 1,
    },
  ],
};
