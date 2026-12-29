// The welcome screen's blocks are edited as one of the phone's modes shows them;
// here they go back into the one kept, which has both.
import { WELCOME_OWN, putInMode, type Mode, type WelcomeBlock } from '@dmtx/schemas';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `shown` is `kept` as a mode shows it, with what was changed. A text comes whole: its editor has the colors of both. */
export function blockFromMode(kept: WelcomeBlock, shown: WelcomeBlock, mode: Mode): WelcomeBlock {
  if (kept.type === 'button' && shown.type === 'button')
    // Another kind of button starts without colors of its own, in both.
    return kept.look === shown.look ? putInMode(kept, mode, WELCOME_OWN.button, shown) : shown;
  if (kept.type === 'list' && shown.type === 'list') return putInMode(kept, mode, WELCOME_OWN.list, shown);
  if (kept.type === 'image' && shown.type === 'image') {
    // Another shape: the part chosen of each picture was for the one before.
    const dark = kept.dark && (kept.ratio === shown.ratio ? kept.dark : { ...kept.dark, crop: null });
    // The first picture chosen is both's.
    if (mode === 'light' || !kept.assetId || !shown.assetId) return { ...shown, ...(dark && { dark }) };
    const { assetId, crop, ...rest } = shown;
    const own = assetId !== kept.assetId || (kept.ratio === shown.ratio && !same(crop, kept.crop));
    return { ...rest, assetId: kept.assetId, crop: kept.ratio === shown.ratio ? kept.crop : null, ...(own && { dark: { assetId, crop } }) };
  }
  return shown;
}
