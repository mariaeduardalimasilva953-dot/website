import assert from "node:assert/strict";
import { test } from "node:test";

process.env.JWT_SECRET = "logo-flow-test-secret";
process.env.CLOUDFLARE_ACCOUNT_ID = "test-account";
process.env.CLOUDFLARE_D1_DATABASE_ID = "test-database";
process.env.CLOUDFLARE_API_TOKEN = "test-cloudflare-token";
process.env.SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
process.env.UPSTASH_REDIS_REST_URL = "";
process.env.UPSTASH_REDIS_REST_TOKEN = "";

const originalFetch = globalThis.fetch;
const storedObjects = new Map();
let bucketCreated = false;
let currentLogoPath = "";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  const method = options.method || "GET";

  if (url.hostname === "api.cloudflare.com") {
    const { sql, params = [] } = JSON.parse(options.body);
    let results = [];
    if (sql.includes("SELECT name, whatsapp_number, logo_path")) {
      results = [{ name: "Doceria teste", whatsapp_number: "", logo_path: currentLogoPath }];
    } else if (sql.includes("SELECT logo_path")) {
      results = [{ logo_path: currentLogoPath }];
    } else if (sql.startsWith("UPDATE configs SET logo_path")) {
      currentLogoPath = params[0];
    }
    return jsonResponse({
      success: true,
      result: [{ success: true, results, meta: { changes: 1 } }]
    });
  }

  if (url.hostname === "supabase.test") {
    const pathname = url.pathname.replace("/storage/v1", "");
    if (pathname === "/bucket/site-branding" && method === "GET") {
      return bucketCreated
        ? jsonResponse({ public: true, file_size_limit: 5242880, allowed_mime_types: ["image/png", "image/jpeg", "image/webp", "image/svg+xml"] })
        : jsonResponse({ message: "not found" }, 404);
    }
    if (pathname === "/bucket" && method === "POST") {
      bucketCreated = true;
      return jsonResponse({ name: "site-branding" });
    }
    if (pathname.startsWith("/object/upload/sign/site-branding/") && method === "POST") {
      return jsonResponse({ signedURL: `${pathname}?token=test-upload-token` });
    }
    if (pathname.startsWith("/object/upload/sign/site-branding/") && method === "PUT") {
      const objectPath = decodeURIComponent(pathname.split("/").slice(5).join("/"));
      storedObjects.set(objectPath, {
        contentType: options.headers["Content-Type"],
        data: Buffer.from(options.body)
      });
      return jsonResponse({ Key: objectPath });
    }
    if (pathname.startsWith("/object/site-branding/") && method === "GET") {
      const objectPath = decodeURIComponent(pathname.slice("/object/site-branding/".length));
      const object = storedObjects.get(objectPath);
      if (!object) return jsonResponse({ message: "not found" }, 404);
      return new Response(object.data, { headers: { "Content-Type": object.contentType } });
    }
    if (pathname.startsWith("/object/site-branding/") && method === "DELETE") {
      const objectPath = decodeURIComponent(pathname.slice("/object/site-branding/".length));
      storedObjects.delete(objectPath);
      return jsonResponse({ message: "deleted" });
    }
    if (pathname.startsWith("/object/public/site-branding/") && method === "GET") {
      const objectPath = decodeURIComponent(pathname.slice("/object/public/site-branding/".length));
      const object = storedObjects.get(objectPath);
      if (!object) return jsonResponse({ message: "not found" }, 404);
      return new Response(object.data, { headers: { "Content-Type": object.contentType } });
    }
  }

  return originalFetch(input, options);
};

const [{ default: app }, { default: jwt }, storage] = await Promise.all([
  import("../src/server.js"),
  import("jsonwebtoken"),
  import("../src/storage/supabase.js")
]);

test("logo upload is admin-only, stored, published, replaceable, and uncached", async (t) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => {
    globalThis.fetch = originalFetch;
    server.close();
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const anonymousResponse = await fetch(`${baseUrl}/api/admin/logo/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: "logo.png", mimeType: "image/png", size: 8 })
  });
  assert.equal(anonymousResponse.status, 401);

  const token = jwt.sign({ id: 1, email: "admin@example.test" }, process.env.JWT_SECRET);
  const headers = {
    "Content-Type": "application/json",
    Cookie: `admin_session=${token}`
  };
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  async function saveLogo(fileName) {
    const uploadUrlResponse = await fetch(`${baseUrl}/api/admin/logo/upload-url`, {
      method: "POST",
      headers,
      body: JSON.stringify({ fileName, mimeType: "image/png", size: png.length })
    });
    assert.equal(uploadUrlResponse.status, 200);
    const upload = await uploadUrlResponse.json();
    assert.match(upload.path, /^logos\/.+\.png$/);

    const storageUpload = await fetch(upload.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      body: png
    });
    assert.equal(storageUpload.status, 200);

    const commit = await fetch(`${baseUrl}/api/admin/logo`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: upload.path })
    });
    assert.equal(commit.status, 200);
    return { path: upload.path, result: await commit.json() };
  }

  const firstLogo = await saveLogo("primeira.png");
  assert.equal(currentLogoPath, firstLogo.path);
  assert.equal(storedObjects.has(firstLogo.path), true);

  const publicConfigResponse = await fetch(`${baseUrl}/api/config`);
  assert.equal(publicConfigResponse.headers.get("cache-control"), "no-store");
  const publicConfig = await publicConfigResponse.json();
  assert.equal(publicConfig.logo_url, firstLogo.result.logo_url);
  const publicImageResponse = await fetch(publicConfig.logo_url);
  assert.equal(publicImageResponse.status, 200);
  assert.deepEqual(Buffer.from(await publicImageResponse.arrayBuffer()), png);

  const secondLogo = await saveLogo("segunda.png");
  assert.equal(currentLogoPath, secondLogo.path);
  assert.equal(storedObjects.has(firstLogo.path), false);
  assert.equal(storedObjects.has(secondLogo.path), true);
  assert.equal((await (await fetch(`${baseUrl}/api/config`)).json()).logo_url, secondLogo.result.logo_url);

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /data-site-logo/);
});

test("image validation accepts supported image signatures and rejects unsafe SVG", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(storage.parseImageDataUrl(`data:image/png;base64,${png.toString("base64")}`).mimeType, "image/png");

  const svg = Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
  assert.equal(storage.parseImageDataUrl(`data:image/svg+xml;base64,${svg.toString("base64")}`).mimeType, "image/svg+xml");

  const unsafeSvg = Buffer.from("<svg><script>alert(1)</script></svg>");
  assert.throws(
    () => storage.parseImageDataUrl(`data:image/svg+xml;base64,${unsafeSvg.toString("base64")}`),
    /conteúdo do arquivo/
  );
});
