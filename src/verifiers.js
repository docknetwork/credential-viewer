// A verifier returns { verified: boolean, error?: string } to show a badge, or null for no badge.
// The viewer performs no cryptographic verification itself: whatever the verifier returns is
// what the viewer displays.

export const noBadge = {
  async verify() {
    return null;
  },
};

// Shows "Verified" for every credential the store returns. Suitable only when everything in
// your store has already been verified (or issued) by you.
export const alwaysVerified = {
  async verify() {
    return { verified: true };
  },
};
