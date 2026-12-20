import { runDeadlineMonitor } from '../services/monitor';

const result = await runDeadlineMonitor();
console.log(JSON.stringify(result, null, 2));
