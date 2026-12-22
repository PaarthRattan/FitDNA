import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { PRICE_ALERT_CAP } from "@/lib/listings/constants";
import { as, createUser, freshDatabase } from "./db";

/* Price alerts are owner-only, only on real listings the user can see, and capped by the database. */

const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";

let db: PGlite;

beforeEach(async () => {
  db = await freshDatabase();
  await createUser(db, ALICE);
  await createUser(db, BOB);
});

async function listing(n: number, importedBy: string[], isDemo = false): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into listings (marketplace, canonical_url, is_demo) values ('grailed', $1, $2) returning id",
    [`https://www.grailed.com/listings/${n}`, isDemo],
  );
  for (const user of importedBy) {
    await db.query("insert into listing_imports (user_id, listing_id, status) values ($1, $2, 'done')", [user, rows[0].id]);
  }
  return rows[0].id;
}

const watch = (user: string, id: string) =>
  db.query(
    `insert into price_alerts (user_id, listing_id, start_price, currency) values ($1, $2, 100, 'USD')
     on conflict (user_id, listing_id) do update set start_price = 90`,
    [user, id],
  );

describe("claim_due_prices", () => {
  const claim = async () => (await db.query<{ id: string }>("select id from claim_due_prices(10, 300, 24, 90)")).rows.map((r) => r.id);

  it("hands out each watched listing once a day, however many people watch it", async () => {
    const id = await listing(1, [ALICE, BOB]);
    await listing(2, [ALICE]);
    await watch(ALICE, id);
    await watch(BOB, id);
    expect(await claim()).toEqual([id]);
    expect(await claim()).toEqual([]);
    await db.query("update listings set restock_claimed_until = null, price_checked_at = now() - interval '23 hours'");
    expect(await claim()).toEqual([]);
    await db.query("update listings set price_checked_at = now() - interval '25 hours'");
    expect(await claim()).toEqual([id]);
  });

  it("skips listings that are gone, and alerts that have run their 90 days", async () => {
    const [gone, old] = [await listing(1, [ALICE]), await listing(2, [ALICE])];
    await watch(ALICE, gone);
    await watch(ALICE, old);
    await db.query("update listings set gone_at = now() where id = $1", [gone]);
    await db.query("update price_alerts set started_at = now() - interval '91 days' where listing_id = $1", [old]);
    expect(await claim()).toEqual([]);
  });

  it("leaves a listing the restock check has claimed, which reads the price too", async () => {
    const { rows } = await db.query<{ id: string }>(
      "insert into listings (marketplace, canonical_url) values ('ssense', 'https://www.ssense.com/en-ca/men/product/a/b/12345678') returning id",
    );
    await watch(ALICE, rows[0].id);
    await db.query("insert into saved_listings (user_id, listing_id, watch_size) values ($1, $2, 'M')", [ALICE, rows[0].id]);
    expect((await db.query("select id from claim_due_restocks(10, 300, 48)")).rows).toHaveLength(1);
    expect(await claim()).toEqual([]);
  });

  it("can't be called by users", async () => {
    for (const user of [ALICE, null]) await expect(as(db, user, claim)).rejects.toThrow(/permission denied/);
  });
});

describe("price_alerts", () => {
  it("are owner-only", async () => {
    const id = await listing(1, [ALICE, BOB]);
    await as(db, ALICE, () => watch(ALICE, id));
    const read = (user: string | null) => as(db, user, () => db.query("select * from price_alerts"));
    expect((await read(ALICE)).rows).toHaveLength(1);
    expect((await read(BOB)).rows).toHaveLength(0);
    expect((await read(null)).rows).toHaveLength(0);
    expect((await as(db, BOB, () => db.query("update price_alerts set start_price = 1"))).affectedRows).toBe(0);
    expect((await as(db, BOB, () => db.query("delete from price_alerts"))).affectedRows).toBe(0);
    await expect(as(db, BOB, () => watch(ALICE, id))).rejects.toThrow(/row-level security/);
  });

  it("need a real listing the user can see, on insert and on update", async () => {
    const mine = await listing(1, [ALICE]);
    const theirs = await listing(2, [BOB]);
    const demo = await listing(3, [], true);
    await expect(as(db, ALICE, () => watch(ALICE, theirs))).rejects.toThrow(/row-level security/);
    await expect(as(db, ALICE, () => watch(ALICE, demo))).rejects.toThrow(/row-level security/);
    await as(db, ALICE, () => watch(ALICE, mine));
    await expect(as(db, ALICE, () => db.query("update price_alerts set listing_id = $1", [theirs]))).rejects.toThrow(/row-level security/);
  });

  it("are capped per user, but an existing one can still be set again at the cap", async () => {
    const ids: string[] = [];
    for (let n = 0; n <= PRICE_ALERT_CAP; n++) ids.push(await listing(n, [ALICE, BOB]));
    for (const id of ids.slice(0, PRICE_ALERT_CAP)) await as(db, ALICE, () => watch(ALICE, id));
    await expect(as(db, ALICE, () => watch(ALICE, ids[PRICE_ALERT_CAP]))).rejects.toThrow(/price_alert_cap/);
    await as(db, ALICE, () => watch(ALICE, ids[0]));
    await as(db, BOB, () => watch(BOB, ids[PRICE_ALERT_CAP]));
  });

  it("can't start in the future, which would keep them checked for longer", async () => {
    const id = await listing(1, [ALICE]);
    await as(db, ALICE, () => watch(ALICE, id));
    await expect(as(db, ALICE, () => db.query("update price_alerts set started_at = now() + interval '1 year'"))).rejects.toThrow(/check constraint/);
  });

  it("let only the server say the user was told, and forget it when the alert changes", async () => {
    const id = await listing(1, [ALICE]);
    await as(db, ALICE, () => watch(ALICE, id));
    await expect(as(db, ALICE, () => db.query("update price_alerts set notified_at = null"))).rejects.toThrow(/permission denied/);
    await db.query("update price_alerts set notified_at = now()");
    const told = async () => (await db.query<{ notified_at: Date | null }>("select notified_at from price_alerts")).rows[0].notified_at;
    expect(await told()).not.toBeNull();
    await as(db, ALICE, () => watch(ALICE, id));
    expect(await told()).toBeNull();
  });

  it("go with the user, and with the listing", async () => {
    const a = await listing(1, [ALICE, BOB]);
    await watch(ALICE, a);
    await watch(BOB, a);
    await db.query("delete from auth.users where id = $1", [ALICE]);
    expect((await db.query("select user_id from price_alerts")).rows).toEqual([{ user_id: BOB }]);
    await db.query("delete from listings where id = $1", [a]);
    expect((await db.query("select * from price_alerts")).rows).toHaveLength(0);
  });
});
