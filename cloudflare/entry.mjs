import app from '../dist/server/index.js';
import {protectWorker} from './gateway-guard.mjs';
export default protectWorker(app);
