import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, next) {
  // A test that reaches the store or the loaders (lib/store.ts, lib/load.ts)
  // meets Next's server-only marker, an empty module outside Next, and Next's
  // entry points, which are .js files with no exports map.
  if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
  if (/^next\/(navigation|headers|cache)$/.test(specifier)) return next(`${specifier}.js`, context);
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/i.test(specifier) && context.parentURL) {
    const base = new URL(specifier, context.parentURL);
    for (const ext of [".ts", ".tsx", "/index.ts"]) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) return next(candidate.href, context);
    }
  }
  return next(specifier, context);
}
