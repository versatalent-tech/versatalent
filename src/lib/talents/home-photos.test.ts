import { test } from "node:test";
import assert from "node:assert/strict";
import { pickHomePhotos } from "./home-photos.ts";

const img = (url: string, title = "") => ({ type: "image", url, title });

test("takes turns between talents, featured first", () => {
  const photos = pickHomePhotos(
    [
      { talentId: "b", name: "Bea", featured: false, portfolio: [img("https://x/b1"), img("https://x/b2")] },
      { talentId: "a", name: "Ana", featured: true, portfolio: [img("https://x/a1", "Shoot"), img("https://x/a2"), img("https://x/a3")] },
    ],
    10,
  );
  assert.deepEqual(
    photos.map((p) => p.src),
    ["https://x/a1", "https://x/b1", "https://x/a2", "https://x/b2", "https://x/a3"],
  );
  assert.equal(photos[0].alt, "Ana, Shoot");
  assert.equal(photos[1].alt, "Bea");
});

test("only uploaded or https images, no videos, no duplicates, no old /public files", () => {
  const photos = pickHomePhotos([
    {
      talentId: "a",
      name: "Ana",
      featured: true,
      portfolio: [
        img("/deejaywg/IMG_8976.jpg"),
        img("http://insecure/x.jpg"),
        { type: "video", url: "https://youtu.be/x" },
        img("/api/uploads/events/a.jpg"),
        img("/api/uploads/events/a.jpg"),
        null,
        "junk",
        img("https://lh3.example/b"),
      ],
    },
  ]);
  assert.deepEqual(
    photos.map((p) => p.src),
    ["/api/uploads/events/a.jpg", "https://lh3.example/b"],
  );
});

test("stops at the limit and copes with a missing portfolio", () => {
  const many = Array.from({ length: 20 }, (_, i) => img(`https://x/${i}`));
  assert.equal(pickHomePhotos([{ talentId: "a", name: "A", featured: true, portfolio: many }], 12).length, 12);
  assert.deepEqual(pickHomePhotos([{ talentId: "a", name: "A", featured: true, portfolio: null }]), []);
});
