// Point d'entrée déployé : API + webhook + file + cron (index.ts) et site SSR (build Astro).
// @ts-ignore — généré par `npm run build:all`
import site from '../../../.build/site/index.js';
import { createWorker } from './index';

export default createWorker(site);
