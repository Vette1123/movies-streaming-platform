import { HASHES_FILE, planIndexNow } from "@/scripts/lib/indexnow.mjs";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const BASE = "https://www.reely.space";
const map = (paths: string[]) =>
  `<urlset>${paths.map((p) => `<url><loc>${BASE}${p}</loc></url>`).join("")}</urlset>`;
const page = "<html><head><title>x</title></head><body>x</body></html>";

afterEach(() => vi.unstubAllGlobals());

it("never asks the live site for a page this build is adding", async () => {
  const out = mkdtempSync(path.join(tmpdir(), "indexnow-"));
  await mkdir(path.join(out, "person"));
  writeFileSync(path.join(out, "person/1.html"), page);
  writeFileSync(path.join(out, "person/2.html"), page);
  writeFileSync(path.join(out, "sitemap.xml"), map(["/person/1", "/person/2"]));

  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(String(url));
    return new Response(
      String(url).includes("sitemap") ? map(["/person/1"]) : page,
    );
  });

  const plan = await planIndexNow({ outDir: out });
  expect(asked).toContain(`${BASE}/person/1`);
  expect(asked).not.toContain(`${BASE}/person/2`);
  expect([...(plan.changed ?? [])]).toEqual([[`${BASE}/person/2`, "new"]]);
});

it("compares with the fingerprints the live build published, not with its pages", async () => {
  const titled = (title: string) => page.replace("<title>x", `<title>${title}`);
  const out = mkdtempSync(path.join(tmpdir(), "indexnow-"));
  writeFileSync(path.join(out, "a.html"), titled("a"));
  writeFileSync(path.join(out, "b.html"), titled("b"));
  writeFileSync(path.join(out, "sitemap.xml"), map(["/a", "/b"]));

  let published: string | null = null;
  let asked: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    asked.push(new URL(url).pathname);
    if (url.includes("sitemap")) return new Response(map(["/a", "/b"]));
    if (url.includes(HASHES_FILE))
      return new Response(published, { status: published ? 200 : 404 });
    return new Response(titled(new URL(url).pathname.slice(1)));
  });

  // The live build published nothing yet: its pages are read, as before.
  expect((await planIndexNow({ outDir: out })).changed?.size).toBe(0);
  expect(asked).toEqual(expect.arrayContaining(["/a", "/b"]));

  published = readFileSync(path.join(out, HASHES_FILE), "utf8");
  writeFileSync(path.join(out, "b.html"), titled("b, edited"));
  asked = [];
  const plan = await planIndexNow({ outDir: out });
  expect([...(plan.changed ?? [])]).toEqual([[`${BASE}/b`, "changed"]]);
  expect(asked.sort()).toEqual([`/${HASHES_FILE}`, "/sitemap.xml"]);
});
