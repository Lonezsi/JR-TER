// Types for synth.js: what the app's #/daw uses.
/** General MIDI program (and channel 9 = drums) to one of the DAW's instruments. */
export function instrumentFor(program: number, channel: number): string;
