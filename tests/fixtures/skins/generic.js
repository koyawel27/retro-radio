/* a valid fake skin whose id comes from the URL: generic.js?id=a */
import { makeSkin } from './base.js';
export default makeSkin(new URL(import.meta.url).searchParams.get('id') || 'ok');
