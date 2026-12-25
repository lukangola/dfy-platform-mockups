// server/lib/limiter.ts
/**
 * At most `max` pieces of work run at once; the rest wait their turn, first come first served.
 * For background pipelines that a person can start many of in one go (adding ten products starts ten
 * research runs): without a limit they all hit Claude and the database together.
 * Never call a limited function from inside another one on the same limiter: with every slot taken
 * the inner call would wait for the outer one for ever.
 */
export function limiter(max: number): <T>(work: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(work: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((go) => waiting.push(go));
    else active++;
    try {
      return await work();
    } finally {
      // hand the slot straight to the next in line, so a newcomer cannot jump the queue
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  };
}
