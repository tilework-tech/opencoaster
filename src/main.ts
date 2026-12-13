import { startAnalytics } from './browser-events';
import { bootstrap } from './app/bootstrap';

startAnalytics('game');
await bootstrap();
