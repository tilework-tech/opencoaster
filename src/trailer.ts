import { startAnalytics, track } from './browser-events';

startAnalytics('trailer');
document
  .getElementById('trailer-video')
  ?.addEventListener('playing', () => track('opencoaster_trailer_played'), { once: true });
