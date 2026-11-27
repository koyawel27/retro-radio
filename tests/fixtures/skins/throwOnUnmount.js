import { makeSkin, rec } from './base.js';
export default makeSkin('throwonunmount', {
  unmount() { rec('throwonunmount').unmount++; throw new Error('fixture: throwOnUnmount'); },
});
