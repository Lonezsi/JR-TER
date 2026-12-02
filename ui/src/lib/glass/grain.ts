/* The grain in glass the browser blurs, so it matches the grain the shader puts in its panes
 * (PANE_FS): one value per css pixel, mostly brightness, triangular, from the Dither dial.
 * A small tile, made once per dial value and set as --grain on <html>; base.css lays it over
 * the film of every overlay glass. A still picture: it never moves, so it never shimmers. */
let made = "";
let madeFor = -1;

export function grainTile(dial: number): string {
  if (dial === madeFor) return made;
  madeFor = dial;
  const amp = 0.16 * Math.max(0, Math.min(2, dial / 100));
  if (amp <= 0) return (made = "none");
  const n = 128;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = Math.random() + Math.random() - 1; // -1..1, triangular
    const white = v > 0;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = white ? 255 : 0;
    img.data[i * 4 + 3] = Math.round(Math.abs(v) * amp * 255);
  }
  g.putImageData(img, 0, 0);
  return (made = `url(${c.toDataURL()})`);
}
