// A mixer channel to keep, copy or move: a strip's volume, pan, width and effects (plugins and sound
// scripts too). Where it goes is the song's (out, sends) and stays behind; so do mute and solo.
//
//   channelOf(strip)          the part of a strip that is the channel, as a fresh copy
//   saved() / save(name, ch) / forget(name)   channels kept with the account (settings.channel_presets),
//                             so a saved one is in every song and on every device
//   clip                      the one copied this visit (Copy, Paste); Copy also puts it on the clipboard
//                             as text, which Paste from the clipboard reads back
//   toFile(name, ch) / fromText(text)   a channel as a file that explains itself, and back
import { app, saveSettings } from "$lib/app.svelte";

export interface Channel { volume?: number; pan?: number; width?: number; fx: unknown[] }
export interface SavedChannel { name: string; channel: Channel }

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export function channelOf(strip: { volume?: number; pan?: number; width?: number; fx?: unknown[] }): Channel {
  const c: Channel = { fx: copy(strip.fx || []) };
  for (const k of ["volume", "pan", "width"] as const) if (typeof strip[k] === "number") c[k] = strip[k];
  return c;
}

export const saved = (): SavedChannel[] => ((app.settings as unknown as { channel_presets?: SavedChannel[] }).channel_presets || []);
export async function save(name: string, channel: Channel) {
  const list = saved().filter((p) => p.name !== name);
  list.push({ name, channel: copy(channel) });
  await saveSettings({ channel_presets: list.slice(-50) } as never);
}
export async function forget(name: string) {
  await saveSettings({ channel_presets: saved().filter((p) => p.name !== name) } as never);
}

export const clip: { channel: Channel | null; from: string } = { channel: null, from: "" };

const FORMAT = "jriter-channel";
/** The file: a channel, and how to read it, in the file itself. */
export function toFile(name: string, channel: Channel): string {
  return JSON.stringify({
    format: FORMAT, v: 1, name,
    about: "A JR!TER mixer channel: a strip's volume (0..1), pan (-1 left .. 1 right), width (% stereo, 100 as is) and its effects in order, each { type, on, ... } as web/daw/mixer.js and rack.js describe them. Open it from a strip's menu in the DAW's Mixer (Load from a file), or paste this text there.",
    channel,
  }, null, 2);
}
/** A channel from a file's text or the clipboard's: the file above, or a bare { fx: [...] }. Null if it is neither. */
export function fromText(text: string): { name: string; channel: Channel } | null {
  try {
    const j = JSON.parse(text);
    const c = j && j.format === FORMAT ? j.channel : j;
    if (!c || typeof c !== "object" || !Array.isArray(c.fx)) return null;
    return { name: typeof j.name === "string" ? j.name : "Channel", channel: channelOf(c) };
  } catch { return null; }
}
