import { expect, it } from 'vitest';
import { allowsAnalytics, filterEvent } from './analytics';

import { destination } from './browser-events';

const visit = {
  hostname: 'opencoaster.noriagentic.com',
  key: 'public-key',
  webdriver: false,
  optOut: null,
};

it('only admits live visits with a key and no privacy signal', () => {
  expect(allowsAnalytics(visit)).toBe(true);
  for (const change of [
    { hostname: 'localhost' },
    { hostname: 'preview.noriagentic.com' },
    { webdriver: true },
    { key: '' },
    { key: undefined },
    { dnt: '1' },
    { dnt: 'yes' },
    { globalPrivacyControl: true },
    { optOut: '0' },
  ]) {
    expect(allowsAnalytics({ ...visit, ...change })).toBe(false);
  }
});

it('keeps Marketing attribution and anonymous identity without page or player text', () => {
  const view = filterEvent(
    {
      event: '$pageview',
      properties: {
        token: 'key',
        distinct_id: 'visitor',
        $process_person_profile: true,
        $pathname: '/',
        $current_url: 'https://opencoaster.noriagentic.com/?private=PRIVATE',
        $referrer: 'https://example.com/PRIVATE',
        title: 'PRIVATE',
        $set: { name: 'PRIVATE' },
        utm_source: 'newsletter',
      },
      $set_once: { $initial_utm_source: 'newsletter', $initial_current_url: 'PRIVATE' },
    },
    'game',
  );
  expect(view).toMatchObject({
    properties: {
      token: 'key',
      distinct_id: 'visitor',
      $process_person_profile: true,
      product: 'opencoaster',
      surface: 'game',
      utm_source: 'newsletter',
    },
    $set_once: { $initial_utm_source: 'newsletter' },
  });
  expect(JSON.stringify(view)).not.toContain('PRIVATE');
});

it('keeps click counts without DOM or arbitrary capture attributes', () => {
  const click = filterEvent(
    {
      event: '$autocapture',
      properties: {
        $event_type: 'click',
        $elements: [{ text: 'PRIVATE' }],
        title: 'PRIVATE',
        arbitrary: 'PRIVATE',
      },
    },
    'trailer',
  );
  expect(click?.properties).toMatchObject({ $event_type: 'click', surface: 'trailer' });
  expect(JSON.stringify(click)).not.toContain('PRIVATE');
  expect(
    JSON.stringify(
      filterEvent(
        { event: 'opencoaster_link_clicked', properties: { destination: 'PRIVATE' } },
        'game',
      ),
    ),
  ).not.toContain('PRIVATE');
  expect(filterEvent({ event: '$snapshot', properties: {} }, 'game')).toBeNull();
});

it('only forwards approved game dimensions', () => {
  for (const [event, data] of [
    ['opencoaster_game_started', { mode: 'scenario' }],
    ['opencoaster_renderer_selected', { renderer: 'WebGL2' }],
    ['opencoaster_renderer_selected', { renderer: 'Canvas2D' }],
    ['opencoaster_coaster_cam_opened', {}],
    ['opencoaster_link_clicked', { destination: 'github' }],
    ['opencoaster_trailer_played', {}],
  ] as const) {
    const sent = filterEvent(
      { event, properties: { ...data, parkName: 'PRIVATE', rideId: 'PRIVATE' } },
      'game',
    );
    expect(sent).toMatchObject({ event, properties: data });
    expect(JSON.stringify(sent)).not.toContain('PRIVATE');
  }
});

it('classifies public links without sending the URL or tracking saves', () => {
  expect(destination(new URL('https://github.com/tilework-tech/opencoaster'))).toBe('github');
  expect(destination(new URL('https://youtu.be/video?id=123'))).toBe('youtube');
  expect(destination(new URL('https://noriagentic.com/jiro-ai-engineering-teammate'))).toBe('jiro');
  expect(destination(new URL('https://noriagentic.com/'))).toBe('nori');
  expect(destination(new URL('blob:https://opencoaster.noriagentic.com/file'))).toBeUndefined();
  expect(destination(new URL('https://unrelated.example/'))).toBeUndefined();
});
