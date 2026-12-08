// Types for projects.js (the DAW's named projects in browser storage).
export interface ProjectEntry { id: string; name: string; updated: number }
export interface BinEntry { id: string; name: string; deleted: number; text: string }
type Rw = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const LIST: string;
export const OPEN: string;
export const BIN: string;
export function projectKey(id: string): string;
export function listProjects(st: Pick<Storage, "getItem">): ProjectEntry[];
export function uniqueName(list: { name: string }[], base?: string): string;
export function createProject(st: Rw, name: string, text?: string, now?: number): ProjectEntry;
export function renameProject(st: Rw, id: string, name: string): boolean;
export function touchProject(st: Rw, id: string, now?: number): void;
export function duplicateProject(st: Rw, id: string, now?: number): ProjectEntry | null;
export function deleteProject(st: Rw, id: string, now?: number): boolean;
export function binList(st: Pick<Storage, "getItem">, now?: number): BinEntry[];
export function restoreProject(st: Rw, id: string, now?: number): ProjectEntry | null;
export function forgetDeleted(st: Rw, id: string): void;
export function openId(st: Pick<Storage, "getItem">): string | null;
export function setOpen(st: Pick<Storage, "setItem">, id: string): void;
export function migrate(st: Storage, now?: number): number;
