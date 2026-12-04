import { describe, expect, it } from 'vitest';
import { CAMPAIGNS } from './marketing';
import { gateFeeAfterVoucher, VoucherKind } from './vouchers';

describe('gate fees under a voucher', () => {
  it('waives the fee for a free park-entry voucher', () => {
    expect(gateFeeAfterVoucher(VoucherKind.FreeEntry, 1_999)).toBe(0);
  });

  it('rounds a half-price fee down to whole cents', () => {
    expect(gateFeeAfterVoucher(VoucherKind.HalfPriceEntry, 1_999)).toBe(999);
  });

  it('leaves the fee alone when no entry voucher applies', () => {
    expect(gateFeeAfterVoucher(VoucherKind.None, 1_999)).toBe(1_999);
    expect(gateFeeAfterVoucher(VoucherKind.FreeRide, 1_999)).toBe(1_999);
  });
});

it('issues no voucher from the advertising campaigns', () => {
  const advertising = CAMPAIGNS.flatMap((campaign, id) =>
    campaign.voucher === VoucherKind.None ? [id] : [],
  );
  expect(advertising).toEqual([1, 5, 7]);
});
