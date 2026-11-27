import { makeSkin, rec } from './base.js';
export default makeSkin('throwonmount', {
  mount(root) {
    rec('throwonmount').mount++;
    root.appendChild(document.createElement('div')).className = 'fx-half-built';
    throw new Error('fixture: throwOnMount');
  },
});
