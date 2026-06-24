import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { asUser, asOwner, pool, ALICE, BOB, CAROL, ACME, GLOBEX } from "./helpers";

// Committed fixtures: one note per tenant. Seeded as the DB owner (bypasses
// RLS) so both rows exist for the RLS-enforced `asUser` queries to read.
let globexNoteId: string;

beforeAll(async () => {
  await asOwner("delete from notes");
  await asOwner(
    "insert into notes (group_id, author_id, body) values ($1, $2, $3)",
    [ACME, ALICE, "Acme private note"]
  );
  const globex = await asOwner(
    "insert into notes (group_id, author_id, body) values ($1, $2, $3) returning id",
    [GLOBEX, BOB, "Globex private note"]
  );
  globexNoteId = globex.rows[0].id;
});

afterAll(async () => {
  await asOwner("delete from notes");
  await pool.end();
});

describe("notes — tenant isolation (enforced by RLS)", () => {
  it("a member sees only their own group's notes", async () => {
    const aliceGroups = await asUser(ALICE, async (q) =>
      (await q("select group_id from notes")).rows.map((r) => r.group_id)
    );
    expect(aliceGroups).toEqual([ACME]);

    const bobGroups = await asUser(BOB, async (q) =>
      (await q("select group_id from notes")).rows.map((r) => r.group_id)
    );
    expect(bobGroups).toEqual([GLOBEX]);
  });

  it("cannot read another group's note even by its id", async () => {
    const rows = await asUser(ALICE, async (q) =>
      (await q("select id from notes where id = $1", [globexNoteId])).rows
    );
    expect(rows).toHaveLength(0);
  });

  it("a multi-group member (carol) sees notes from both her groups", async () => {
    const groups = await asUser(CAROL, async (q) =>
      (await q("select group_id from notes order by group_id")).rows.map((r) => r.group_id)
    );
    expect(groups).toEqual([ACME, GLOBEX]);
  });

  it("cannot insert a note into a group the user does not belong to", async () => {
    await expect(
      asUser(BOB, (q) =>
        q("insert into notes (group_id, author_id, body) values ($1, $2, $3)", [
          ACME,
          BOB,
          "sneaky cross-tenant note",
        ])
      )
    ).rejects.toThrow();

    // And nothing leaked through: Acme still has only its seeded note.
    const acmeCount = await asUser(ALICE, async (q) =>
      (await q("select count(*)::int as n from notes")).rows[0].n
    );
    expect(acmeCount).toBe(1);
  });

  it("cannot create a note authored as another user", async () => {
    // group is fine (alice ∈ Acme) but author_id is spoofed -> RLS check fails.
    await expect(
      asUser(ALICE, (q) =>
        q("insert into notes (group_id, author_id, body) values ($1, $2, $3)", [
          ACME,
          BOB,
          "spoofed author",
        ])
      )
    ).rejects.toThrow();
  });

  it("a member can insert a note into their own group", async () => {
    const rows = await asUser(ALICE, async (q) =>
      (await q(
        "insert into notes (group_id, author_id, body) values ($1, $2, $3) returning group_id",
        [ACME, ALICE, "alice's own note"]
      )).rows
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].group_id).toBe(ACME);
  });
});
