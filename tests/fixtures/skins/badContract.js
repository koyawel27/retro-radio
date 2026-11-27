/* contract version wrong and setDrawer missing */
import { makeSkin } from './base.js';
const skin = makeSkin('badcontract', { contract: 2 });
delete skin.setDrawer;
export default skin;
