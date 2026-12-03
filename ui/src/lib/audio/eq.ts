/* The maths behind the equaliser and limiter displays: no DOM, no drawing. The code lives in
 * web/daw/rack.js with the rest of the effects engine, shared with the DAW.
 *
 * PUBLIC API: see web/daw/rack.js (the Equaliser and Limiter sections).
 */
export {
  F_MIN, F_MAX, GRID_F, LABEL_F, RANGES, DEFAULT_RANGE, TYPE_LABEL, BAND_TYPES, GAINLESS, isGainless,
  freqToX, xToFreq, gainToY, yToGain, bandAt, newId, newBand, bandAtPoint, addBand, dragBand, MAX_BANDS, cleanBands,
  qFromWheel, qReach, reachSpan, spectrumY, spectrumPoints, curveY, gridSteps, fmtHz,
  DB_MIN, DB_MAX, HISTORY, REDUCTION_MAX_DB, DEFAULT_LIMITER, LIMITER_KNOBS, GAIN_TRIM,
  dbToX, xToDb, limiterValues, limiterLineAt, setLimiterLine, ReductionHistory,
  type Size,
} from "../../../../web/daw/rack.js";
