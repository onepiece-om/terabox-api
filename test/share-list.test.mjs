/* global Buffer, URL, Response, process */
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { resolveShare } from "./src/lib/terabox";
      export { Budget } from "./src/lib/budget";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
});
const { resolveShare, Budget } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

const FILE = { fs_id: "42", server_filename: "clip.mp4", size: "100", isdir: "0" };
const listing = { errno: 0, list: [FILE], share_id: 1, uk: 2, sign: "s", timestamp: 3 };

function mock(list) {
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname === "/share/list") {
      calls.push(url.searchParams.get("shorturl"));
      return Response.json(list(url.searchParams.get("shorturl")));
    }
    if (url.pathname.startsWith("/wap/")) return new Response("<html></html>");
    return new Response('<script>fn("' + "A".repeat(40) + '")</script>');
  };
  return calls;
}

const run = () => resolveShare("https://terasharefile.com/s/1AbC", "ndus=x", new Budget());

test("lists with the id without the leading 1, as share/list is documented", async () => {
  const calls = mock((id) => (id === "AbC" ? listing : { errno: 105 }));
  assert.equal((await run()).files[0].fsId, "42");
  assert.equal(calls[0], "AbC");
});

test("a not-found on one id spelling still tries the other", async () => {
  mock((id) => (id === "1AbC" ? listing : { errno: 105 }));
  assert.equal((await run()).files.length, 1);
});

test("a really missing share reports not_found with errnos, within budget", async () => {
  const calls = mock(() => ({ errno: 105 }));
  await assert.rejects(run(), (e) => {
    assert.equal(e.code, "not_found");
    assert.equal(e.details.step, "share_list");
    assert.deepEqual(e.details.errnos, [105]);
    return true;
  });
  assert.ok(calls.length <= 8, `used ${calls.length} list calls`);
});

test("a CAPTCHA wall is not hidden behind not_found", async () => {
  mock((id) => (id === "AbC" ? { errno: 400210 } : { errno: 105 }));
  await assert.rejects(run(), (e) => e.code === "verification_required");
});

test("a password gate is still final", async () => {
  const calls = mock(() => ({ errno: -9 }));
  await assert.rejects(run(), (e) => e.code === "password_required");
  assert.equal(calls.length, 1);
});
