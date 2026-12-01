"use client";

import { useEffect } from "react";
import { registerWebMcpTools } from "@mercatus-liber/agent-commerce/webmcp";

/**
 * Offers this store's shopper tools to an agent running in the buyer's browser (WebMCP),
 * through the store's public MCP endpoint. Renders nothing, and does nothing in browsers
 * without WebMCP or when agent access is off.
 */
export function WebMcpTools({ endpoint }: { endpoint: string }) {
  useEffect(() => {
    const controller = new AbortController();
    void registerWebMcpTools({ endpoint, signal: controller.signal }).catch(() => null);
    return () => controller.abort();
  }, [endpoint]);
  return null;
}
