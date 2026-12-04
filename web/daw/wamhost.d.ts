// Types for wamhost.js (plain JS): which plugin sites this account allows (kept by the server). Only what the app uses.
export function sitesReady(): Promise<void>;
export function allowed(url: string | undefined): boolean;
export function allow(url: string | undefined): Promise<boolean>;
export function forget(url: string | undefined): Promise<boolean>;
