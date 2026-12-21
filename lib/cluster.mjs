import * as reference from './cluster-reference.mjs';
import * as fast from './cluster-fast.mjs';
import { native, metrics } from './accelerate.mjs';
import { log } from './log.mjs';

let enabled = process.env.MARKING_NATIVE !== '0';
function run(name) {
  if (enabled) {
    try {
      return fast[name]();
    } catch (error) {
      // The accelerated operation rolls back its savepoint before throwing.
      enabled = false;
      console.warn('marking.news reference fallback', name, error.code || error.name);
    }
  }
  return reference[name]();
}
export function clusterNew() {
  const start = performance.now();
  const result = run('clusterNew');
  if (result) log('engine', `index=${enabled} native=${!!native} feeds=${metrics.feeds} pairs=${metrics.pairs} clusterMs=${(performance.now()-start).toFixed(2)}`);
  return result;
}
export const mergeStories = () => run('mergeStories');
export const detectFollowups = () => run('detectFollowups');
