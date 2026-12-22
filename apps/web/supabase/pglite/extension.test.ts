import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { as, createUser, freshDatabase } from "./db";

/*
 * Pages read by the browser extension: kept per user, never in the shared listing rows,
 * and written only with a current `extension` consent. Deleting never needs consent.
 */

const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";

let db: PGlite;
let listing: string;

beforeEach(async () => {
  db = await freshDatabase();
  await createUser(db, ALICE);
  await createUser(db, BOB);
  const { rows } = await db.query<{ id: string }>(
    "insert into listings (marketplace, canonical_url) values ('grailed', 'https://www.grailed.com/listings/42') returning id",
  );
  listing = rows[0].id;
  await db.query("insert into listing_imports (user_id, listing_id, status, origin) values ($1, $2, 'done', 'extension')", [ALICE, listing]);
});

const consent = (owner: string, action: "granted" | "withdrawn" = "granted") =>
  db.query("insert into consents (user_id, scope, action, policy_version) values ($1, 'extension', $2, 'v1')", [owner, action]);

const read = (user: string, listingId = listing) =>
  as(db, user, () =>
    db.query(
      "insert into listing_page_reads (user_id, listing_id, title, extractor_version, content_hash) values ($1, $2, 'Beta LT', 'regex-2', 'h')",
      [user, listingId],
    ),
  );

describe("listing page reads", () => {
  it("need a current extension consent", async () => {
    await expect(read(ALICE)).rejects.toThrow(/row-level security/);
    await consent(ALICE);
    await read(ALICE);
    await consent(ALICE, "withdrawn");
    await expect(
      as(db, ALICE, () => db.query("update listing_page_reads set title = 'x' where listing_id = $1", [listing])),
    ).rejects.toThrow(/row-level security/);
  });

  it("are the owner's alone, and only for listings they can see", async () => {
    await consent(ALICE);
    await consent(BOB);
    await read(ALICE);
    expect((await as(db, ALICE, () => db.query("select * from listing_page_reads"))).rows).toHaveLength(1);
    expect((await as(db, BOB, () => db.query("select * from listing_page_reads"))).rows).toHaveLength(0);
    // Bob never imported the listing, so it isn't visible to him.
    await expect(read(BOB)).rejects.toThrow(/row-level security/);
    await expect(
      as(db, BOB, () =>
        db.query("insert into listing_page_reads (user_id, listing_id, extractor_version, content_hash) values ($1, $2, 'v', 'h')", [
          ALICE,
          listing,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("can be deleted without consent, and go with the user", async () => {
    await consent(ALICE);
    await read(ALICE);
    await consent(ALICE, "withdrawn");
    expect((await as(db, ALICE, () => db.query("delete from listing_page_reads"))).affectedRows).toBe(1);

    await consent(ALICE);
    await read(ALICE);
    await db.query("delete from auth.users where id = $1", [ALICE]);
    expect((await db.query("select * from listing_page_reads")).rows).toHaveLength(0);
  });

  it("are purged 90 days after the last read", async () => {
    await consent(ALICE);
    await read(ALICE);
    await db.query("update listing_page_reads set read_at = now() - interval '91 days'");
    const { rows } = await db.query("select * from purge_expired()");
    expect(rows[0]).toMatchObject({ page_reads_deleted: 1 });
  });
});

describe("the extension consent scope", () => {
  it("is accepted alongside data and scan", async () => {
    await consent(ALICE);
    await expect(
      db.query("insert into consents (user_id, scope, action, policy_version) values ($1, 'browsing', 'granted', 'v1')", [ALICE]),
    ).rejects.toThrow(/check constraint/);
  });
});
