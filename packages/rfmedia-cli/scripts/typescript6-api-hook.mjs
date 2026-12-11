// Module resolution hook registered by generate-lidarr-client.mjs.
//
// TypeScript 7 ships no JS compiler API, but @hey-api/openapi-ts still
// consumes that API from the "typescript" package. Redirect only the
// @hey-api packages' "typescript" imports to the TypeScript 6 API (the
// typescript6 alias) so the rest of the repo can compile with TypeScript 7.

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "typescript" && context.parentURL?.includes("/@hey-api/")) {
    return nextResolve("typescript6", context);
  }
  return nextResolve(specifier, context);
}
