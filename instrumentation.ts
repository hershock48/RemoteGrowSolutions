import type { Instrumentation } from "next";

/**
 * One line in the hosting's log for every request the server failed on.
 *
 * Until 2026-11-30 a failed save or a page that threw left only Next's own
 * stack in the log, with nothing to say which facility or which form it was.
 * The error screen shows the person a code (the digest). This writes that
 * code beside what failed, so a code read out over the phone finds the
 * route, the facility and the kind of request in one search.
 *
 * What is logged: the digest, the error's name and message, the route (its
 * pattern, such as /f/[slug]/rooms/[id]), whether it was a page, an action
 * or a route handler, the method, the path with no query string, and the
 * facility's sign-in name when the path has one. What is never logged: the
 * query string, cookies, headers, or anything typed into a form. An error
 * message can quote a value, so it is cut to 300 characters.
 *
 * It only logs. Nothing here may throw or wait on a network: a fault in the
 * reporting must never be the thing that fails a request.
 */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  try {
    const e = err as Error & { digest?: string };
    const path = String(request.path ?? "").split("?")[0];
    console.error(
      "[rgs] request failed",
      JSON.stringify({
        digest: e?.digest,
        error: e?.name,
        message: String(e?.message ?? err).slice(0, 300),
        route: context.routePath,
        kind: context.routeType,
        method: request.method,
        path,
        facility: /^\/f\/([a-z0-9-]{1,40})(?:\/|$)/.exec(path)?.[1],
      }),
    );
  } catch {
    /* never let the log line fail the request */
  }
};
