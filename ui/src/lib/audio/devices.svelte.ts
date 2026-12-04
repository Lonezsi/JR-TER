/* Which microphone records and which speakers or headphones play, chosen on the Vocals
 * panel and remembered in this browser (devices differ per machine, so not per account).
 *
 * The output applies to everything the app plays: the whole engine runs through one
 * AudioContext, and that is what gets pointed at the device (setSinkId, where the browser
 * has it; elsewhere the picker isn't shown).
 *
 *   devices                       { inputs, outputs, input, output, named }
 *   refreshDevices()              list them again (names appear once the mic is allowed)
 *   setInput(id), setOutput(id)
 *   micConstraint()               the deviceId part of getUserMedia's audio constraints
 *   applyOutput(ctx)              point an AudioContext at the chosen output
 *   canPickOutput()
 */
const IN_KEY = "jriter.mic", OUT_KEY = "jriter.speaker";
const read = (k: string) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const write = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };

export const devices = $state({
  inputs: [] as MediaDeviceInfo[],
  outputs: [] as MediaDeviceInfo[],
  input: read(IN_KEY),
  output: read(OUT_KEY),
  /** False until the browser gives names (it only does after the mic has been allowed). */
  named: false,
});

/* The browser lists the system's "default" and "communications" entries beside the real
 * devices they point at, so they are left out, unless leaving them out would leave nothing:
 * a phone often reports only "default" until the mic is allowed. The same device can also
 * appear twice (once per route), so a label seen in the same group is shown once. */
function pick(all: MediaDeviceInfo[], kind: MediaDeviceKind): MediaDeviceInfo[] {
  const of = all.filter((d) => d.kind === kind);
  const real = of.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  const seen = new Set<string>();
  return (real.length ? real : of).filter((d) => {
    const key = `${d.groupId}|${d.label || d.deviceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    devices.inputs = pick(all, "audioinput");
    devices.outputs = pick(all, "audiooutput");
    devices.named = all.some((d) => !!d.label);
  } catch { /* nothing to list */ }
}

/** Ask for the mic once, only to learn the devices' names (and to see headsets that stay
 *  hidden until it is allowed), and let go of it at once. False when it was refused. */
export async function askForDevices(): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch { return false; }
  await refreshDevices();
  return true;
}

export function setInput(id: string) { devices.input = id; write(IN_KEY, id); }

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let current: SinkContext | null = null;
export const canPickOutput = () => typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;
/** Worth showing the output picker: the browser can route, and has something to route to.
 *  A phone lists only its default; there the phone's own media controls choose. */
export const outputsToPick = () => canPickOutput() && devices.outputs.some((d) => d.deviceId !== "default");

export function applyOutput(ctx: AudioContext | null) {
  current = ctx as SinkContext | null;
  if (current?.setSinkId) current.setSinkId(devices.output || "").catch(() => { /* gone: stays on default */ });
}
export function setOutput(id: string) {
  devices.output = id; write(OUT_KEY, id);
  applyOutput(current);
}

export function micConstraint(): MediaTrackConstraints {
  return devices.input ? { deviceId: { ideal: devices.input } } : {};
}

if (typeof navigator !== "undefined" && navigator.mediaDevices?.addEventListener) {
  navigator.mediaDevices.addEventListener("devicechange", () => { void refreshDevices(); });
}
