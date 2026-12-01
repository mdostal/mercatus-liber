import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClerkAdminBackendUsers, ClerkAdminUserLike } from "../src/index.js";
import { createClerkAdminAuthAdapter } from "../src/index.js";

/**
 * Every test in this file wires createClerkAdminAuthAdapter with an injected
 * mock -- no real @clerk/nextjs/server call (`auth`, `currentUser`,
 * `clerkClient`) is ever exercised here. There are no live Clerk credentials
 * in this environment; a real network call would simply fail, but more
 * importantly this suite's job is to prove the adapter's own role-mapping
 * and fail-closed logic, not Clerk's API itself. See README.md.
 */

function fakeUser(overrides: Partial<ClerkAdminUserLike> & { id: string }): ClerkAdminUserLike {
  return {
    primaryEmailAddress: { emailAddress: `${overrides.id}@example.com` },
    publicMetadata: {},
    ...overrides,
  };
}

describe("createClerkAdminAuthAdapter", () => {
  describe("getCurrentSession", () => {
    it("returns null when the mock reports no authenticated user (auth() has no userId)", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: null })),
        currentUser: vi.fn(async () => {
          throw new Error("must not be called when auth() reports no userId");
        }),
      });

      expect(await adapter.getCurrentSession()).toBeNull();
    });

    it("returns null when auth() reports a userId but currentUser() resolves nothing", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_1" })),
        currentUser: vi.fn(async () => null),
      });

      expect(await adapter.getCurrentSession()).toBeNull();
    });

    it("returns the exact role from publicMetadata.role when it is a valid role", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_admin" })),
        currentUser: vi.fn(async () =>
          fakeUser({ id: "user_admin", publicMetadata: { role: "admin" }, primaryEmailAddress: { emailAddress: "admin@example.com" } }),
        ),
      });

      expect(await adapter.getCurrentSession()).toEqual({
        userId: "user_admin",
        email: "admin@example.com",
        role: "admin",
      });
    });

    it("returns the exact role for 'owner' too, not just 'admin'", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_owner" })),
        currentUser: vi.fn(async () => fakeUser({ id: "user_owner", publicMetadata: { role: "owner" } })),
      });

      expect((await adapter.getCurrentSession())?.role).toBe("owner");
    });

    it("gives no admin session when publicMetadata.role is missing (a Clerk account alone is not admin access)", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_no_role" })),
        currentUser: vi.fn(async () => fakeUser({ id: "user_no_role", publicMetadata: {} })),
      });

      expect(await adapter.getCurrentSession()).toBeNull();
    });

    it("gives no admin session when publicMetadata.role holds an invalid value", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_bad_role" })),
        currentUser: vi.fn(async () => fakeUser({ id: "user_bad_role", publicMetadata: { role: "superadmin" } })),
      });

      expect(await adapter.getCurrentSession()).toBeNull();
    });

    it("gives no admin session when publicMetadata itself is absent", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_no_metadata" })),
        currentUser: vi.fn(async () => fakeUser({ id: "user_no_metadata", publicMetadata: undefined })),
      });

      expect(await adapter.getCurrentSession()).toBeNull();
    });

    it("gives unassigned users 'viewer' only when the store opts in (public demo), never more", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_stranger" })),
        currentUser: vi.fn(async () => fakeUser({ id: "user_stranger", publicMetadata: { role: "superadmin" } })),
        unassignedRole: "viewer",
      });

      expect((await adapter.getCurrentSession())?.role).toBe("viewer");
    });

    it("falls back to emailAddresses[0] when primaryEmailAddress is absent", async () => {
      const adapter = createClerkAdminAuthAdapter({
        auth: vi.fn(async () => ({ userId: "user_fallback_email" })),
        currentUser: vi.fn(async () =>
          fakeUser({
            id: "user_fallback_email",
            primaryEmailAddress: null,
            emailAddresses: [{ emailAddress: "fallback@example.com" }],
            publicMetadata: { role: "viewer" },
          }),
        ),
      });

      expect((await adapter.getCurrentSession())?.email).toBe("fallback@example.com");
    });
  });

  describe("listAdminUsers", () => {
    it("lists only users with a valid role; unassigned sign-ups are not admins", async () => {
      const users: ClerkAdminBackendUsers = {
        getUserList: vi.fn(async () => ({
          data: [
            fakeUser({ id: "user_owner", publicMetadata: { role: "owner" } }),
            fakeUser({ id: "user_missing_role", publicMetadata: {} }),
            fakeUser({ id: "user_invalid_role", publicMetadata: { role: "not-a-role" } }),
          ],
        })),
        updateUserMetadata: vi.fn(async () => {
          throw new Error("not exercised in this test");
        }),
      };
      const adapter = createClerkAdminAuthAdapter({ users: vi.fn(async () => users) });

      const result = await adapter.listAdminUsers();

      expect(result).toEqual([
        { userId: "user_owner", email: "user_owner@example.com", role: "owner" },
      ]);
    });

    it("pages through every Clerk user, not just the first page", async () => {
      const page = (start: number, n: number) => Array.from({ length: n }, (_, i) => fakeUser({ id: `u${start + i}`, publicMetadata: { role: "viewer" } }));
      const getUserList = vi.fn(async (params?: { limit?: number; offset?: number }) => ({
        data: (params?.offset ?? 0) === 0 ? page(0, params?.limit ?? 10) : page(params?.limit ?? 10, 3),
      }));
      const users: ClerkAdminBackendUsers = { getUserList, updateUserMetadata: vi.fn() };
      const adapter = createClerkAdminAuthAdapter({ users: vi.fn(async () => users) });

      const result = await adapter.listAdminUsers();

      expect(getUserList).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength((getUserList.mock.calls[0]![0]!.limit ?? 0) + 3);
    });

    it("returns an empty list when the mock user-list call returns no users", async () => {
      const users: ClerkAdminBackendUsers = {
        getUserList: vi.fn(async () => ({ data: [] })),
        updateUserMetadata: vi.fn(async () => {
          throw new Error("not exercised in this test");
        }),
      };
      const adapter = createClerkAdminAuthAdapter({ users: vi.fn(async () => users) });

      expect(await adapter.listAdminUsers()).toEqual([]);
    });
  });

  describe("setAdminUserRole", () => {
    let updateUserMetadata: ReturnType<typeof vi.fn>;
    let adapter: ReturnType<typeof createClerkAdminAuthAdapter>;

    beforeEach(() => {
      updateUserMetadata = vi.fn(async (userId: string, params: { publicMetadata: Record<string, unknown> }) =>
        fakeUser({ id: userId, publicMetadata: params.publicMetadata }),
      );
      const users: ClerkAdminBackendUsers = {
        getUserList: vi.fn(async () => {
          throw new Error("not exercised in this test");
        }),
        updateUserMetadata,
      };
      adapter = createClerkAdminAuthAdapter({ users: vi.fn(async () => users) });
    });

    it("invokes the mock's update-metadata call with exactly the given userId and role", async () => {
      await adapter.setAdminUserRole("user_42", "admin");

      expect(updateUserMetadata).toHaveBeenCalledTimes(1);
      expect(updateUserMetadata).toHaveBeenCalledWith("user_42", { publicMetadata: { role: "admin" } });
    });

    it("works for every valid role (owner/admin/viewer), not just 'admin'", async () => {
      await adapter.setAdminUserRole("user_1", "owner");
      await adapter.setAdminUserRole("user_2", "viewer");

      expect(updateUserMetadata).toHaveBeenNthCalledWith(1, "user_1", { publicMetadata: { role: "owner" } });
      expect(updateUserMetadata).toHaveBeenNthCalledWith(2, "user_2", { publicMetadata: { role: "viewer" } });
    });
  });
});
