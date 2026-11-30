"use client";
import { useCallback } from "react";
import { useParams } from "next/navigation";
// Both hooks bind navigation and requests to the route of this component.
export function usePanelPath() {
  const params = useParams<{ tenantSlug?: string }>() ?? {};
  return useCallback(
    (path: string) => {
      if (
        path === "/painel/login" ||
        /^\/painel\/(?:estabelecimentos|conta)(?:\/|$)/.test(path)
      )
        return path;
      return params.tenantSlug && path.startsWith("/painel")
        ? `/painel/${encodeURIComponent(params.tenantSlug)}${path.slice(7)}`
        : path;
    },
    [params.tenantSlug],
  );
}

export function usePanelFetch() {
  const params = useParams<{ tenantSlug?: string }>() ?? {};
  const slug = params.tenantSlug;
  return useCallback(
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const headers = new Headers(
        input instanceof Request ? input.headers : undefined,
      );
      new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
      if (slug && url.startsWith("/api/painel/"))
        headers.set("x-establishment-slug", slug);
      return fetch(input, { ...init, headers, cache: "no-store" });
    },
    [slug],
  );
}
