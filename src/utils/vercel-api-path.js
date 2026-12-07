const rewritePathParameter = "__vercel_api_path";

export function restoreVercelApiPath(request) {
  const requestUrl = new URL(request.url || "/", "http://vercel.local");
  const rewrittenPaths = requestUrl.searchParams.getAll(rewritePathParameter);
  const queryPath = rewrittenPaths.at(-1) ??
    request.query?.[rewritePathParameter];
  const capturedPath = Array.isArray(queryPath) ? queryPath.at(-1) : queryPath;

  if (capturedPath === undefined || capturedPath === null) return true;

  const segments = String(capturedPath).replace(/^\/+/, "").split("/");
  if (!segments.length || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    return false;
  }

  requestUrl.searchParams.delete(rewritePathParameter);
  request.url = `/api/${segments.map((segment) => encodeURIComponent(segment)).join("/")}${requestUrl.search}`;
  return true;
}
