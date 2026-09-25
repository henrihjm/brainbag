import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Vitest config runs without `globals: true`, so Testing Library's implicit
// cleanup never registers — component tests would accumulate DOM across a file.
afterEach(cleanup);
