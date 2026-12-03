// Types for wamhost.js (plain JS): which plugin sites this browser allows. Only what the app uses.
export function allowed(url: string | undefined): boolean;
export function allow(url: string | undefined): void;
export function forget(url: string | undefined): void;
