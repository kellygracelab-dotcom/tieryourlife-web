import { defineConfig, devices } from "@playwright/test";
import { portFrom } from "./config/emulator-ports";

const PORT = portFrom(process.env.TYL_WEB_SMOKE_PORT, 4173, "TYL_WEB_SMOKE_PORT");
const HOST = "127.0.0.1";
// The site as it is released, built in two seconds: the development server
// lays the stylesheets in another order, and seven smokes passed on it that
// the built site failed (27.12.2026). TYL_WEB_SMOKE_DEV=1 takes the
// development server, to see a change without building.
const ON_DEV_SERVER = process.env.TYL_WEB_SMOKE_DEV === "1";
const AT = `--host ${HOST} --port ${PORT} --strictPort`;
// A folder for each port, so two suites side by side do not empty each other's.
const BUILT = `dist-e2e/${PORT}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // On a desk where someone is also working, ten browsers at once starve
  // WebKit: it stops passing the "element is stable" check and a press times
  // out after 30 s, a different smoke each time. Five whole runs with ten: two
  // failed, 25 to 45 s. Five with four: none failed, 32 s every time. The
  // cause below that is not established. CI keeps its own count, and its retry.
  workers: process.env.CI === undefined ? 4 : undefined,
  forbidOnly: process.env.CI !== undefined,
  // None here on purpose: a smoke that needs a second go is how a real race
  // was found (the press on a page still assembling itself).
  retries: process.env.CI === undefined ? 0 : 1,
  reporter: process.env.CI === undefined ? "list" : "github",
  use: {
    baseURL: `http://${HOST}:${PORT}`,
    trace: "retain-on-failure",
    // The newcomer's tips stay away from the smokes, which are about something
    // else; e2e/tips.spec.ts asks for them with a clean browser.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://${HOST}:${PORT}`,
          localStorage: [{ name: "tyl.tips", value: '{"off":true,"seen":[]}' }],
        },
      ],
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    // Safari's engine: the nearest thing to an iPhone a machine without one can run.
    { name: "safari", use: { ...devices["Desktop Safari"] } },
    { name: "iphone", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    // The e2e mode runs without App Check, and every request the page makes
    // is answered by a fixture, so the smokes never leave the machine.
    command: ON_DEV_SERVER
      ? `npx vite --mode e2e ${AT}`
      : `npx vite build --mode e2e --outDir ${BUILT} --emptyOutDir --logLevel warn && npx vite preview --mode e2e --outDir ${BUILT} ${AT}`,
    url: `http://${HOST}:${PORT}`,
    // Never a build left running: it would be of the code as it was.
    reuseExistingServer:
      ON_DEV_SERVER && process.env.CI === undefined && process.env.TYL_WEB_SMOKE_PORT === undefined,
    timeout: 120_000,
  },
});
