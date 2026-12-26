/**
 * Build stamp shown on the Device screen and in every SignalTrace export.
 * CI (.github/workflows/android-apk.yml) overwrites this file right before assembleDebug
 * with the short git SHA and the UTC build time. Local builds keep 'dev'.
 */
export const BUILD_SHA: string = 'dev';
export const BUILD_TIME_UTC: string = 'dev';
