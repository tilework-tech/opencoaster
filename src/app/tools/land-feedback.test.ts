import { describe, expect, it } from 'vitest';
import { LandResult } from '../../sim/map/land-tool';
import { landPreviewText } from './land-feedback';

describe('landPreviewText', () => {
  it('shows a clear guidance prompt in Paint mode when no surface or edge is selected yet', () => {
    expect(landPreviewText('paint', LandResult.InvalidEdit, 0)).toBe(
      'Choose a terrain surface or cliff edge to paint.',
    );
  });

  it('shows the formatted price for valid edits and standard refusals otherwise', () => {
    expect(landPreviewText('raise', LandResult.Ok, 1500)).toBe('Raise land: $15.00');
    expect(landPreviewText('raise', LandResult.InvalidEdit, 0)).toBe(
      'That land change is not valid.',
    );
  });
});
