import { describe, expect, it } from "vitest";
import { recordPrice } from "./price-record";

/** Just enough of the Supabase client: one alert, and what gets written. */
function fakeAdmin(alert: { start_price: number; target_price: number | null }) {
  const row = { user_id: "u1", listing_id: "l1", currency: "USD", started_at: new Date().toISOString(), notified_at: null as string | null, ...alert };
  const written: Record<string, object[]> = { price_observations: [], notifications: [] };
  const update = (values: { notified_at: string | null }) => {
    let onlyUnmarked = false;
    const query = {
      eq: () => query,
      is: () => ((onlyUnmarked = true), query),
      then: (resolve: (r: object) => void) => {
        const applies = !onlyUnmarked || row.notified_at === null;
        if (applies) Object.assign(row, values);
        resolve({ error: null, count: applies ? 1 : 0 });
      },
    };
    return query;
  };
  const from = (table: string) => ({
    insert: async (value: object) => (written[table].push(value), { error: null }),
    select: () => ({ eq: async () => ({ data: [{ ...row }], error: null }) }),
    update,
  });
  return { admin: { from } as unknown as Parameters<typeof recordPrice>[0], written };
}

const usd = (price: number | null) => ({ price, currency: "USD" });

describe("recordPrice", () => {
  it("announces each drop once, and again after the price has been back up", async () => {
    const { admin, written } = fakeAdmin({ start_price: 100, target_price: null });
    const after = async (price: number) => (await recordPrice(admin, "l1", usd(price)), written.notifications.length);
    expect(await after(100)).toBe(0);
    expect(await after(80)).toBe(1);
    expect(await after(75)).toBe(1);
    expect(await after(110)).toBe(1);
    expect(await after(90)).toBe(2);
    expect(written.notifications[0]).toEqual({ user_id: "u1", kind: "price_drop", listing_id: "l1" });
    expect(written.price_observations).toHaveLength(5);
  });

  it("sends one notification when two reads finish together", async () => {
    const { admin, written } = fakeAdmin({ start_price: 100, target_price: null });
    await Promise.all([recordPrice(admin, "l1", usd(80)), recordPrice(admin, "l1", usd(80))]);
    expect(written.notifications).toHaveLength(1);
  });

  it("waits for the target, in the alert's currency", async () => {
    const { admin, written } = fakeAdmin({ start_price: 100, target_price: 60 });
    await recordPrice(admin, "l1", usd(80));
    await recordPrice(admin, "l1", { price: 50, currency: "CAD" });
    expect(written.notifications).toHaveLength(0);
    await recordPrice(admin, "l1", usd(60));
    expect(written.notifications).toHaveLength(1);
  });

  it("records nothing without a price", async () => {
    const { admin, written } = fakeAdmin({ start_price: 100, target_price: null });
    await recordPrice(admin, "l1", usd(null));
    expect(written.price_observations).toHaveLength(0);
  });
});
