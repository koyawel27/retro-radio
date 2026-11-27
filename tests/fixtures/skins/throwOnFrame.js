import { makeSkin, rec } from './base.js';
export default makeSkin('throwonframe', {
  frame() { rec('throwonframe').frame++; throw new Error('fixture: throwOnFrame'); },
});
