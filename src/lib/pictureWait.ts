/**
 * How long a picture is waited for before what shows it stops waiting: an
 * editor's tile gives up and shows its name, a shared image is drawn without
 * it, and a list's tile stops shimmering and shows what has come, the rest
 * fading in as they come (Designer, 15.12). The same 8 s everywhere.
 */
export const PICTURE_WAIT_MS = 8_000;
