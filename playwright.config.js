import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  timeout: 20000,
  reporter: "list",
  use: { browserName: "chromium", channel: process.env.PW_CHANNEL || "chrome" },
});
