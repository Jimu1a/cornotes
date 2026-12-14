import type { Notebook } from './model';
import type { ColonyGroup,Arrival } from './colony-v24';
export function colonyGroups(data:Notebook,arrival:Arrival|null,focusId:string): (ColonyGroup & {count:number})[];
