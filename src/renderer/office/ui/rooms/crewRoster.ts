// Crew mode's side of crewCharacters.ts

import { characterRegistry } from '../../character/registry';
import { pickerGroupOf } from '../../character/rosterGroups';
import { setRosterProvider } from './crewCharacters';

setRosterProvider(() =>
  characterRegistry.list().map((c) => ({
    id: c.def.id,
    source: c.source,
    inRandomPool: c.def.inRandomPool,
    group: pickerGroupOf(c),
  })),
);
