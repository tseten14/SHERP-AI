/** In plain language: Checks setup behavior, including regressions that should not return after a change. */
/** Vitest setup: jest-dom matchers plus automatic React cleanup between tests. */
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
