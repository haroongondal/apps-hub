// node:fs/promises for media.js, with hooks so a test can step in during a rename, a copy or a stat (to cancel a job at that
// moment, or to make a rename fail with EXDEV as across volumes). With no hook set, every call is the real one.
import real from 'node:fs/promises';

export const fakeFs = { rename: null, copyFile: null, stat: null };

export default new Proxy(real, {
  get(target, key) {
    if ((key === 'rename' || key === 'copyFile' || key === 'stat') && fakeFs[key]) {
      const hook = fakeFs[key];
      return (...args) => hook(...args, target[key].bind(target));
    }
    return target[key];
  },
});
