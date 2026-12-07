import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreVercelApiPath } from "../src/utils/vercel-api-path.js";

test("restores rewritten API path and preserves other query parameters", () => {
  const request = {
    url: "/api/[...path]?__vercel_api_path=auth%2Fstatus&next=page"
  };

  assert.equal(restoreVercelApiPath(request), true);
  assert.equal(request.url, "/api/auth/status?next=page");
});

test("rejects unsafe rewritten API path segments", () => {
  const request = { url: "/api/[...path]?__vercel_api_path=auth%2F..%2Fadmin" };

  assert.equal(restoreVercelApiPath(request), false);
});
