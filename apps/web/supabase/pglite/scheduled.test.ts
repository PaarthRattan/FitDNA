import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { as, createUser, freshDatabase } from "./db";

/*
 * Saved searches, their results, notifications, restock watching and the server-only
 * tables. The user owns their searches; the run state, results and notifications are
 * written by the scheduler (the superuser here, the secret-key client in the app).
 * Column grants stop users changing anything the scheduler owns.
 */

const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";

let db: PGlite;

beforeEach(async () => {
  db = await freshDatabase();
  await createUser(db, ALICE);
  await createUser(db, BOB);
});

async function searchFor(user: string, query = "arcteryx jacket", marketplace = "grailed", domain = "grailed.com"): Promise<string> {
  const { rows } = await as(db, user, () =>
    db.query<{ id: string }>(
      "insert into saved_searches (user_id, marketplace, domain, query) values ($1, $2, $3, $4) returning id",
      [user, marketplace, domain, query],
    ),
  );
  return rows[0].id;
}

/** As the scheduler. */
async function resultFor(user: string, searchId: string, url = "https://www.grailed.com/listings/123"): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into search_results (saved_search_id, user_id, marketplace, canonical_url, title) values ($1, $2, 'grailed', $3, 'Beta LT') returning id",
    [searchId, user, url],
  );
  return rows[0].id;
}

async function retailListing(url = "https://www.ssense.com/en-ca/men/product/a/b/12345678", marketplace = "ssense"): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into listings (marketplace, canonical_url, title) values ($1, $2, 'Jacket') returning id",
    [marketplace, url],
  );
  return rows[0].id;
}

const count = async (user: string | null, table: string) =>
  (await as(db, user, () => db.query(`select * from ${table}`))).rows.length;

describe("saved searches", () => {
  it("belong to their owner only", async () => {
    await searchFor(ALICE);
    expect(await count(ALICE, "saved_searches")).toBe(1);
    expect(await count(BOB, "saved_searches")).toBe(0);
    expect(await count(null, "saved_searches")).toBe(0);
    await expect(
      as(db, BOB, () =>
        db.query("insert into saved_searches (user_id, marketplace, domain, query) values ($1, 'ebay', 'ebay.com', 'x')", [ALICE]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("are limited to 10 per user", async () => {
    for (let i = 0; i < 10; i++) await searchFor(ALICE, `query ${i}`);
    await expect(searchFor(ALICE, "one more")).rejects.toThrow(/limit reached/);
    await expect(searchFor(BOB, "bob's first")).resolves.toBeTruthy();
  });

  it("only allow the four scheduled sites and sane values", async () => {
    await expect(searchFor(ALICE, "x", "depop", "depop.com")).rejects.toThrow(/check constraint/);
    await expect(searchFor(ALICE, "   ")).rejects.toThrow(/check constraint/);
    await expect(
      as(db, ALICE, () =>
        db.query("insert into saved_searches (user_id, marketplace, domain, query, interval_hours) values ($1, 'ebay', 'ebay.com', 'x', 1)", [ALICE]),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("let the owner edit the search but not the scheduler's run state", async () => {
    const id = await searchFor(ALICE);
    const edited = await as(db, ALICE, () => db.query("update saved_searches set query = 'beta lt', interval_hours = 12 where id = $1", [id]));
    expect(edited.affectedRows).toBe(1);
    for (const column of ["last_run_at = now()", "fail_count = 0", "blocked_until = null", "claimed_until = null", "user_id = user_id"]) {
      await expect(as(db, ALICE, () => db.query(`update saved_searches set ${column} where id = $1`, [id]))).rejects.toThrow(
        /permission denied/,
      );
    }
    expect((await as(db, BOB, () => db.query("update saved_searches set query = 'x' where id = $1", [id]))).affectedRows).toBe(0);
  });

  it("clear the failure state when the owner turns a search back on", async () => {
    const id = await searchFor(ALICE);
    await db.query("update saved_searches set enabled = false, fail_count = 3, blocked_until = now() + interval '1 day' where id = $1", [id]);
    await as(db, ALICE, () => db.query("update saved_searches set enabled = true where id = $1", [id]));
    const { rows } = await db.query<{ fail_count: number; blocked_until: string | null }>(
      "select fail_count, blocked_until from saved_searches where id = $1",
      [id],
    );
    expect(rows[0]).toEqual({ fail_count: 0, blocked_until: null });
  });

  it("keep the failure state when the scheduler records a run", async () => {
    const id = await searchFor(ALICE);
    await db.query("update saved_searches set fail_count = 2, last_status = 'failed' where id = $1", [id]);
    const { rows } = await db.query<{ fail_count: number }>("select fail_count from saved_searches where id = $1", [id]);
    expect(rows[0].fail_count).toBe(2);
  });
});

describe("search results and notifications", () => {
  it("are written only by the scheduler and read only by their owner", async () => {
    const search = await searchFor(ALICE);
    await expect(
      as(db, ALICE, () =>
        db.query("insert into search_results (saved_search_id, user_id, marketplace, canonical_url) values ($1, $2, 'grailed', 'https://x.test/1')", [
          search,
          ALICE,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    const result = await resultFor(ALICE, search);
    await db.query("insert into notifications (user_id, kind, search_result_id) values ($1, 'new_hit', $2)", [ALICE, result]);
    await expect(
      as(db, ALICE, () => db.query("insert into notifications (user_id, kind, search_result_id) values ($1, 'new_hit', $2)", [ALICE, result])),
    ).rejects.toThrow(/row-level security/);

    for (const table of ["search_results", "notifications"]) {
      expect(await count(ALICE, table)).toBe(1);
      expect(await count(BOB, table)).toBe(0);
      expect(await count(null, table)).toBe(0);
    }
  });

  it("let the owner hide a result and mark a notification seen, and nothing else", async () => {
    const search = await searchFor(ALICE);
    const result = await resultFor(ALICE, search);
    const { rows } = await db.query<{ id: string }>(
      "insert into notifications (user_id, kind, search_result_id) values ($1, 'new_hit', $2) returning id",
      [ALICE, result],
    );
    expect((await as(db, ALICE, () => db.query("update search_results set hidden = true where id = $1", [result]))).affectedRows).toBe(1);
    expect((await as(db, ALICE, () => db.query("update notifications set seen_at = now() where id = $1", [rows[0].id]))).affectedRows).toBe(1);
    await expect(as(db, ALICE, () => db.query("update search_results set title = 'x' where id = $1", [result]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ALICE, () => db.query("update notifications set kind = 'restock' where id = $1", [rows[0].id]))).rejects.toThrow(
      /permission denied/,
    );
    expect((await as(db, BOB, () => db.query("update search_results set hidden = true where id = $1", [result]))).affectedRows).toBe(0);
  });

  it("can't attach a result to someone else's search", async () => {
    const search = await searchFor(ALICE);
    await expect(resultFor(BOB, search)).rejects.toThrow(/foreign key/);
  });

  it("go when the search or the user goes", async () => {
    const search = await searchFor(ALICE);
    const result = await resultFor(ALICE, search);
    await db.query("insert into notifications (user_id, kind, search_result_id) values ($1, 'new_hit', $2)", [ALICE, result]);
    await as(db, ALICE, () => db.query("delete from saved_searches where id = $1", [search]));
    expect((await db.query("select * from search_results")).rows).toHaveLength(0);
    expect((await db.query("select * from notifications")).rows).toHaveLength(0);

    const again = await searchFor(BOB);
    await resultFor(BOB, again);
    await db.query("delete from auth.users where id = $1", [BOB]);
    expect((await db.query("select * from saved_searches")).rows).toHaveLength(0);
    expect((await db.query("select * from search_results")).rows).toHaveLength(0);
  });

  it("require the right fields for each kind of notification", async () => {
    const listing = await retailListing();
    await expect(db.query("insert into notifications (user_id, kind, listing_id) values ($1, 'restock', $2)", [ALICE, listing])).rejects.toThrow(
      /check constraint/,
    );
    await db.query("insert into notifications (user_id, kind, listing_id, size_label) values ($1, 'restock', $2, 'M')", [ALICE, listing]);
    await expect(db.query("insert into notifications (user_id, kind) values ($1, 'new_hit')", [ALICE])).rejects.toThrow(/check constraint/);
  });
});

describe("retail listings and restock watching", () => {
  it("accept the two retailers, with sizes and a size guide", async () => {
    const id = await retailListing("https://www.endclothing.com/products/x-jacket", "end");
    await db.query(
      `update listings set sizes = '[{"label":"M","in_stock":true}]', size_guide = '[{"label":"M","chest_min_cm":92,"chest_max_cm":97},{"label":"L","chest_min_cm":98,"chest_max_cm":103}]' where id = $1`,
      [id],
    );
    await expect(db.query("update listings set size_guide = '[]' where id = $1", [id])).rejects.toThrow(/check constraint/);
    await expect(
      db.query("insert into listings (marketplace, canonical_url) values ('zalando', 'https://www.zalando.test/x')"),
    ).rejects.toThrow(/check constraint/);
  });

  it("let the owner choose the size to watch, but only the scheduler records stock", async () => {
    const listing = await retailListing();
    await db.query("insert into listing_imports (user_id, listing_id, status) values ($1, $2, 'done')", [ALICE, listing]);
    await as(db, ALICE, () => db.query("insert into saved_listings (user_id, listing_id) values ($1, $2)", [ALICE, listing]));
    expect(
      (await as(db, ALICE, () => db.query("update saved_listings set watch_size = 'M' where listing_id = $1", [listing]))).affectedRows,
    ).toBe(1);
    await expect(
      as(db, ALICE, () => db.query("update saved_listings set watch_in_stock = true where listing_id = $1", [listing])),
    ).rejects.toThrow(/permission denied/);
    expect(
      (await as(db, BOB, () => db.query("update saved_listings set watch_size = 'L' where listing_id = $1", [listing]))).affectedRows,
    ).toBe(0);

    await db.query("update saved_listings set watch_in_stock = false where listing_id = $1", [listing]);
    await as(db, ALICE, () => db.query("update saved_listings set watch_size = 'L' where listing_id = $1", [listing]));
    const { rows } = await db.query<{ watch_in_stock: boolean | null }>("select watch_in_stock from saved_listings where listing_id = $1", [listing]);
    expect(rows[0].watch_in_stock).toBeNull();
  });
});

describe("the import origin", () => {
  it("defaults to a pasted link", async () => {
    const listing = await retailListing();
    await db.query("insert into listing_imports (user_id, listing_id) values ($1, $2)", [ALICE, listing]);
    const { rows } = await db.query<{ origin: string }>("select origin from listing_imports");
    expect(rows[0].origin).toBe("paste");
    await expect(
      db.query("insert into listing_imports (user_id, listing_id, origin) values ($1, $2, 'crawl')", [ALICE, listing]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("claiming due work", () => {
  it("hands each due search out once, until its lease runs out", async () => {
    const due = await searchFor(ALICE, "due");
    const recent = await searchFor(ALICE, "ran an hour ago");
    const off = await searchFor(BOB, "turned off");
    const blocked = await searchFor(BOB, "blocked");
    await db.query("update saved_searches set last_run_at = now() - interval '1 hour' where id = $1", [recent]);
    await db.query("update saved_searches set enabled = false where id = $1", [off]);
    await db.query("update saved_searches set blocked_until = now() + interval '1 hour' where id = $1", [blocked]);

    const first = await db.query<{ id: string }>("select id from claim_due_searches(10, 300)");
    expect(first.rows.map((r) => r.id)).toEqual([due]);
    expect((await db.query("select id from claim_due_searches(10, 300)")).rows).toHaveLength(0);

    await db.query("update saved_searches set claimed_until = now() - interval '1 second' where id = $1", [due]);
    expect((await db.query<{ id: string }>("select id from claim_due_searches(10, 300)")).rows.map((r) => r.id)).toEqual([due]);
  });

  it("respects each search's interval", async () => {
    const twelve = await searchFor(ALICE, "every 12 hours");
    const day = await searchFor(ALICE, "every day");
    await db.query("update saved_searches set interval_hours = 12 where id = $1", [twelve]);
    await db.query("update saved_searches set last_run_at = now() - interval '13 hours'");
    expect((await db.query<{ id: string }>("select id from claim_due_searches(10, 300)")).rows.map((r) => r.id)).toEqual([twelve]);
    expect(day).toBeTruthy();
  });

  it("re-checks stock only for retail listings someone is watching", async () => {
    const watched = await retailListing();
    const unwatched = await retailListing("https://www.ssense.com/en-ca/men/product/a/c/22345678");
    const resale = await db.query<{ id: string }>(
      "insert into listings (marketplace, canonical_url) values ('grailed', 'https://www.grailed.com/listings/9') returning id",
    );
    for (const id of [watched, unwatched, resale.rows[0].id]) {
      await db.query("insert into saved_listings (user_id, listing_id) values ($1, $2)", [ALICE, id]);
    }
    await db.query("update saved_listings set watch_size = 'M' where listing_id in ($1, $2)", [watched, resale.rows[0].id]);

    const claimed = await db.query<{ id: string }>("select id from claim_due_restocks(10, 300, 48)");
    expect(claimed.rows.map((r) => r.id)).toEqual([watched]);
    expect((await db.query("select id from claim_due_restocks(10, 300, 48)")).rows).toHaveLength(0);

    await db.query("update listings set restock_claimed_until = null, sizes_checked_at = now() - interval '1 hour' where id = $1", [watched]);
    expect((await db.query("select id from claim_due_restocks(10, 300, 48)")).rows).toHaveLength(0);
  });

  it("can't be called by users", async () => {
    for (const user of [ALICE, null]) {
      await expect(as(db, user, () => db.query("select * from claim_due_searches(10, 300)"))).rejects.toThrow(/permission denied/);
      await expect(as(db, user, () => db.query("select * from claim_due_restocks(10, 300, 48)"))).rejects.toThrow(/permission denied/);
    }
  });
});

describe("server-only tables", () => {
  it("can't be read or written by any API role", async () => {
    await db.query("insert into scrape_runs (kind, marketplace, status, credits) values ('search', 'ebay', 'ok', 1)");
    await db.query("insert into extension_connect_codes (code_hash, user_id, expires_at) values ($1, $2, now() + interval '2 minutes')", [
      "a".repeat(64),
      ALICE,
    ]);
    for (const user of [ALICE, null]) {
      expect(await count(user, "scrape_runs")).toBe(0);
      expect(await count(user, "extension_connect_codes")).toBe(0);
      await expect(
        as(db, user, () => db.query("insert into scrape_runs (kind, marketplace, status) values ('search', 'ebay', 'ok')")),
      ).rejects.toThrow(/row-level security/);
      await expect(
        as(db, user, () =>
          db.query("insert into extension_connect_codes (code_hash, user_id, expires_at) values ($1, $2, now())", ["b".repeat(64), ALICE]),
        ),
      ).rejects.toThrow(/row-level security/);
    }
  });
});

describe("retention", () => {
  it("purges old results, notifications, ledger rows and expired codes", async () => {
    const search = await searchFor(ALICE);
    const old = await resultFor(ALICE, search, "https://www.grailed.com/listings/1");
    const fresh = await resultFor(ALICE, search, "https://www.grailed.com/listings/2");
    await db.query("update search_results set last_seen_at = now() - interval '31 days' where id = $1", [old]);
    await db.query("insert into notifications (user_id, kind, search_result_id, created_at) values ($1, 'new_hit', $2, now() - interval '31 days')", [
      ALICE,
      fresh,
    ]);
    await db.query("insert into notifications (user_id, kind, search_result_id) values ($1, 'new_hit', $2)", [ALICE, fresh]);
    await db.query("insert into scrape_runs (kind, marketplace, status, created_at) values ('search', 'ebay', 'ok', now() - interval '91 days')");
    await db.query("insert into scrape_runs (kind, marketplace, status) values ('search', 'ebay', 'ok')");
    await db.query("insert into extension_connect_codes (code_hash, user_id, expires_at) values ($1, $2, now() - interval '2 days')", [
      "c".repeat(64),
      ALICE,
    ]);

    const { rows } = await db.query("select * from purge_expired()");
    expect(rows[0]).toMatchObject({ search_results_deleted: 1, notifications_deleted: 1, scrape_runs_deleted: 1 });
    expect((await db.query("select * from search_results")).rows).toHaveLength(1);
    expect((await db.query("select * from notifications")).rows).toHaveLength(1);
    expect((await db.query("select * from scrape_runs")).rows).toHaveLength(1);
    expect((await db.query("select * from extension_connect_codes")).rows).toHaveLength(0);
  });
});
