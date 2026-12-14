import type { Kind } from './model';
export type ColonyGroup = {id: string; name: string; icon: string; items: {record: {id: string; title: string}; block: {id: string; type: Kind; text: string; title: string; note: string; url: string; src: string; cover: string; ratio?: number}}[]};
export type Arrival = {groupId: string; recordId: string};
export type ColonyLabel = {type: 'group' | 'content' | 'overview'; groupId: string; noteId?: string; blockId?: string; id?: string; text?: string; icon?: string; src?: string; x?: number; y?: number; w?: number; h?: number; opacity?: number; active?: boolean};
export interface ColonyScene {
  historyRestore(saved:unknown):boolean;
  historyStatus():{offset:number;angle?:number};
  hasHistory(): boolean;
  historyScroll(delta:number):boolean;
  setDragging(value:boolean):void;
  draw(ctx: unknown, now: number, images?: (src: string) => unknown): void;
  focus(id: string): void;
  setHomeMarine(id: string): void;
  fishHit(x: number, y: number): boolean;
  fishBounds(): { x0:number; x1:number; y0:number; y1:number }[];
  pick(x: number, y: number): ColonyLabel | null;
  tip(groupId: string, recordId?: string): {x:number;y:number} | null;
  rotate(dx: number, dy: number): void;
  tilt(gamma: number, beta: number): void;
  surge(x: number, y: number): void;
  recenter(): void;
  bloom(now: number): void;
  labels(): ColonyLabel[];
  diagnostics(time: number): unknown;
}
export function createColonyScene(groups: ColonyGroup[], width: number, height: number, reduced?: boolean, arrival?: Arrival | null, initialFocus?: string, grow?: boolean): ColonyScene;
