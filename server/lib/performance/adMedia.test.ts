// server/lib/performance/adMedia.test.ts
import { describe, expect, it } from "vitest";
import { MAX_FRAMES, durationOf, frameTimes, htmlToText, isPublicPage, transcriptLines } from "./adMedia.js";

describe("frameTimes", () => {
  it("looks at the hook every second, then every 2 seconds", () => {
    expect(frameTimes(12)).toEqual([0, 1, 2, 3, 4, 6, 8, 10]);
    expect(frameTimes(2.5)).toEqual([0, 1, 2]);
    expect(frameTimes(0.1)).toEqual([0]);
  });
  it("spreads at most 24 frames over a long video, up to its end", () => {
    const t = frameTimes(180);
    expect(t).toHaveLength(MAX_FRAMES);
    expect(t[t.length - 1]).toBeGreaterThan(178);
    expect(t[t.length - 1]).toBeLessThan(180);
    for (const d of [5, 35.7, 54.1, 63.2, 600]) expect(frameTimes(d).length).toBeLessThanOrEqual(MAX_FRAMES);
  });
});

describe("durationOf", () => {
  it("reads ffmpeg's info", () => {
    expect(durationOf("  Duration: 00:01:03.20, start: 0.000000, bitrate: 1330 kb/s")).toBeCloseTo(63.2);
    expect(durationOf("no such file")).toBeNull();
  });
});

describe("transcriptLines", () => {
  it("puts the time before each segment and falls back to the text", () => {
    expect(transcriptLines("x", [{ timestamp: [0, 2.4], text: " You need this." }, { timestamp: [63.9, 66], text: "Try it" }, { text: "" }])).toBe("[0:00] You need this.\n[1:03] Try it");
    expect(transcriptLines(" plain ", undefined)).toBe("plain");
  });
});

describe("landing page", () => {
  it("keeps the readable text and marks headings", () => {
    const html = `<html><head><style>.a{}</style></head><body><nav>Shop</nav><h1 class="x">11 reasons &amp; more</h1><p>Smells like a <b>spa</b>&#33;</p><p>Smells like a <b>spa</b>&#33;</p><script>alert("<p>no</p>")</script><footer>Imprint</footer></body></html>`;
    expect(htmlToText(html)).toBe("# 11 reasons & more\nSmells like a spa !");
  });
  it("only reads public https pages", () => {
    expect(isPublicPage("https://www.guestsonearth.com/pages/x?y=1")).toBe(true);
    for (const u of ["http://guestsonearth.com", "https://localhost/x", "https://127.0.0.1/", "https://[::1]/", "https://db.internal/", "https://example.com:8080/", "file:///etc/passwd", "x"]) expect(isPublicPage(u)).toBe(false);
  });
});
