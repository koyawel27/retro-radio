/* within the contract limits (≤ 4000) but larger than any test screen */
import { makeSkin } from './base.js';
const skin = makeSkin('toolarge');
skin.geometry = { ...skin.geometry, full: { w: 3900, h: 3900, resize: 'none' }, minFull: { w: 3900, h: 3900 } };
export default skin;
