// Types for together.js: a library song's DAW project kept on the server, friends in it with you.
export interface Person { id: string | number; name: string; hue: number; cursor?: { tab?: string; track?: number; beat?: number | null } }
export interface Together { saved(): void; stop(): void }
export function apiPrefix(shareId?: string | null): string;
export function startTogether(opts: {
  songId: string; shareId?: string | null;
  getText(): string; applyText(text: string): void;
  getCursor(): { tab: string; track: number; beat: number | null };
  onPeople(list: Person[]): void; onStatus?(s: "ok" | "offline"): void; onReady?(): void;
  /** True while the project here is the untouched default: the server's first answer is taken as it is. */
  isBlank?(): boolean;
}): Together;
