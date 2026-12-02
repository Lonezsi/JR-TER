/* The rack: the effects a preset runs, in order. The code lives in web/daw/rack.js, the one
 * effects engine the song's Sound tab, its vocals and the DAW's mixer all run, so an effect
 * sounds and reads the same wherever it is. This file only gives it the ui's names.
 *
 * PUBLIC API: see web/daw/rack.js (UNITS ADDABLE MAX_UNITS newUnit rackOf valueOf summary
 * shapeOf buildUnit).
 */
export {
  UNITS, ADDABLE, MAX_UNITS, newUnit, rackOf, valueOf, summary, shapeOf, buildUnit,
  type Knob, type BuiltUnit,
} from "../../../../web/daw/rack.js";
