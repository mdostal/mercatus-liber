// Copy this file into your own Convex project's convex/ directory -- see this
// directory's README.md. Called by @mercatus-liber/adapter-convex as
// "carts:get" and "carts:save". Each cart is one document holding the cart as JSON,
// so carts survive between serverless requests (and agents can hold one).
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const get = query({
  args: { externalId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("carts")
      .withIndex("by_external_id", (q) => q.eq("externalId", args.externalId))
      .unique();
  },
});

export const save = mutation({
  args: { externalId: v.string(), value: v.string(), updatedAt: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("carts")
      .withIndex("by_external_id", (q) => q.eq("externalId", args.externalId))
      .unique();
    if (existing) await ctx.db.patch(existing._id, { value: args.value, updatedAt: args.updatedAt });
    else await ctx.db.insert("carts", args);
  },
});
