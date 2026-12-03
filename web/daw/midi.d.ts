// Types for midi.js: what the app's #/daw Browser uses.
export interface MidiNote { pitch: number; start: number; length: number; velocity: number }
export function parseMidi(buf: Uint8Array): { tracks: { notes: MidiNote[] }[] };
