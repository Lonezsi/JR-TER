// Types for fxops.js (plain JS): a mixer strip's effects as the effects chain (FxChain) sees them.
import type { MixFx } from "./mixer";
import type { RackUnit, Band, LimiterSettings } from "./rack";
export interface ChainData { rack: RackUnit[]; bands: Band[]; rack_v: number; limiter: LimiterSettings; gain: number; bypass: boolean }
export interface ChainOps {
  addUnit(kind: string): string | null;
  removeUnit(id: string): void;
  moveUnit(id: string, by: -1 | 1): void;
  moveUnitTo(id: string, at: number): void;
  toggleUnit(id: string): void;
  setUnit(id: string, key: string, value: number | string): void;
  editUnit(id: string, fn: (u: RackUnit) => void): void;
  applyToUnit(id: string, values: Record<string, unknown>, label?: string): void;
  edit(fn: (d: ChainData) => void, opts?: unknown): void;
}
export function addFxTo(list: MixFx[], what: { type: string; name?: string; code?: string }): string;
export function chainData(list: MixFx[]): ChainData;
export function chainOps(deps: { list: () => MixFx[]; change: (fn: () => void, how: "shape" | "value") => void; toast: (text: string, undo?: boolean) => void }): ChainOps;
