import { test, expect } from "@playwright/test";
import { solve } from "../src/components/navigation/solver";
const jobs = Array.from({ length: 3 }, () => ({
  demand: 1,
  earliest: 0,
  latest: 60,
}));
const matrix = [
  [0, 20, 5],
  [5, 0, 20],
  [20, 5, 0],
];
test("optimization honors asymmetric costs, fleet capacity and arrival windows", () => {
  expect(solve(matrix, jobs, 1, 2).best).toEqual({
    tours: [[2, 1]],
    seconds: 15,
  });
  expect(solve(matrix, jobs, 1, 1).best).toBeUndefined();
  expect(solve(matrix, jobs, 2, 1).best?.seconds).toBe(50);
  const waiting = jobs.map((j, i) => ({ ...j, earliest: i === 2 ? 1 : 0 }));
  expect(solve(matrix, waiting, 1, 2).best?.seconds).toBe(70);
  const impossible = jobs.map((j, i) => ({ ...j, latest: i === 1 ? 0 : 60 }));
  expect(solve(matrix, impossible, 1, 2).best).toBeUndefined();
});
test("analysis rejects out-of-area and oversized tracks before calling the provider", async ({
  request,
}) => {
  const url = "/api/map/analysis";
  expect(
    (
      await request.post(url, {
        data: {
          task: "match",
          points: [
            [0, 0],
            [0, 1],
          ],
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(url, {
        data: { task: "match", points: Array(251).fill([-83.74, 42.27]) },
      })
    ).status(),
  ).toBe(400);
  expect((await request.post(url, { data: "x".repeat(33000) })).status()).toBe(
    413,
  );
});
