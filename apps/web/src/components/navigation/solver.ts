export type Delivery = { demand: number; earliest: number; latest: number };
export type Plan = { tours: number[][]; seconds: number };

// Enumerate ordered depot tours. The small UI limit bounds the search to 6! orders.
export function solve(
  times: number[][],
  stops: Delivery[],
  fleet: number,
  capacity: number,
) {
  const jobs = stops.slice(1).map((_, i) => i + 1);
  let best: Plan | undefined;
  function evaluate(tours: number[][]) {
    let total = 0;
    for (const tour of tours) {
      let time = 0,
        load = 0,
        prev = 0;
      for (const i of tour) {
        time = Math.max(time + times[prev][i], stops[i].earliest * 60);
        load += stops[i].demand;
        if (load > capacity || time > stops[i].latest * 60) return;
        prev = i;
      }
      total += time + times[prev][0];
    }
    return total;
  }
  function visit(order: number[], left: number[]) {
    if (left.length) {
      for (const i of left)
        visit(
          [...order, i],
          left.filter((n) => n !== i),
        );
      return;
    }
    for (
      let split = fleet === 1 ? order.length : 1;
      split <= (fleet === 1 ? order.length : order.length - 1);
      split++
    ) {
      const tours = [order.slice(0, split), order.slice(split)].filter(
        (t) => t.length,
      );
      const seconds = evaluate(tours);
      if (seconds !== undefined && (!best || seconds < best.seconds))
        best = { tours, seconds };
    }
  }
  visit([], jobs);
  const half = Math.ceil(jobs.length / fleet);
  const baseline =
    fleet === 1 ? [jobs] : [jobs.slice(0, half), jobs.slice(half)];
  return { best, baseline, baselineSeconds: evaluate(baseline) };
}
