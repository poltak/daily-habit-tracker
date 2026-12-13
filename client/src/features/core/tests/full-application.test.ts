import { describe, expect, inject, it } from "vitest";
import { createFullApplication } from "./full-application.js";
import { TEST_OWNER_CREDENTIALS } from "./test-owner.js";

describe("full application fixture", () => {
  it("should stop accepting D1 batches when the backend closes", async () => {
    const { backend } = await createFullApplication();
    await backend.close();

    await expect(
      backend.atomic((storage) => storage.catalog.planSeedCatalog()),
    ).rejects.toThrow(/database is not open/i);
  });

  it("should keep test clocks independent across devices and applications", async () => {
    const first = await createFullApplication();
    const second = await createFullApplication();
    const start = first.backend.services.clock.now();
    first.frontend.services.clock.advance(1000);
    expect(first.frontend.services.clock.now()).toBe(start + 1000);
    expect(first.backend.services.clock.now()).toBe(start);
    expect(second.frontend.services.clock.now()).toBe(start);
  });

  it("should give each application its own database", async () => {
    const first = await createFullApplication();
    const second = await createFullApplication();
    const readNames = async ({ backend }: typeof first) => {
      const passkeys = await backend.db
        .selectFrom("passkeys")
        .select("name")
        .execute();
      return passkeys.map((passkey) => passkey.name);
    };

    await first.backend.db
      .updateTable("passkeys")
      .set({ name: "Changed" })
      .execute();

    expect(await readNames(first)).toEqual(["Changed"]);
    expect(await readNames(second)).toEqual([TEST_OWNER_CREDENTIALS.name]);
  });

  it("should start the backend again on the same database, where the session of the owner is still valid", async () => {
    const { owner, restartBackend } = await createFullApplication();
    const [cookie = ""] = inject("databaseTemplate").signedIn.setCookies;
    const token = cookie.split(";")[0]?.split("=")[1] ?? "";

    const restarted = await restartBackend();

    expect(await restarted.logic.authSession.authenticate({ token })).toEqual({
      passkeyId: owner.passkey.id,
      renewed: false,
    });
  });
});
