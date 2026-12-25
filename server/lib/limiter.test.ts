// server/lib/limiter.test.ts
import { describe, expect, it } from "vitest";
import { limiter } from "./limiter.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("limiter", () => {
  it("runs at most `max` at once, in order, and frees the slot when work fails", async () => {
    const run = limiter(2);
    let active = 0, peak = 0;
    const started: number[] = [];
    const gates: Array<() => void> = [];
    const job = (n: number, fail = false) => run(async () => {
      started.push(n); active++; peak = Math.max(peak, active);
      await new Promise<void>((r) => gates.push(r));
      active--;
      if (fail) throw new Error(`job ${n} failed`);
      return n;
    });
    const all = [job(1), job(2, true), job(3), job(4), job(5)].map((p) => p.then((v) => `ok ${v}`, (e: Error) => e.message));
    await tick();
    expect(started).toEqual([1, 2]);
    gates[1](); await tick(); await tick();
    expect(started).toEqual([1, 2, 3]);
    gates[0](); await tick(); await tick();
    expect(started).toEqual([1, 2, 3, 4]);
    gates[2](); gates[3](); await tick(); await tick();
    expect(started).toEqual([1, 2, 3, 4, 5]);
    gates[4]();
    expect(await Promise.all(all)).toEqual(["ok 1", "job 2 failed", "ok 3", "ok 4", "ok 5"]);
    expect(peak).toBe(2);
    // the slots are free again afterwards
    expect(await run(async () => "again")).toBe("again");
    expect(await Promise.all([run(async () => 1), run(async () => 2), run(async () => 3)])).toEqual([1, 2, 3]);
  });
});
