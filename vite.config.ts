/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import {
  DEBUG_TOKEN_VAR,
  debugTokenDefine,
  keepOutOfBundle,
  LEAKY_DEBUG_TOKEN_VAR,
  refuseLeakyDebugToken,
} from "./config/debug-token.ts";
import { buildVersionDefine } from "./config/build-version.ts";
import { emulatorPort } from "./config/emulator-ports.ts";
import { preloadApp } from "./config/preload-app.ts";
import { previewShell, searchPages } from "./config/search-pages.ts";

// The same paths are Hosting rewrites in production, so the client never
// needs a different base URL. In development they go to the backend's Firebase
// emulator (`vite --mode emulator`, e2e-proxy/README.md), or to the live
// functions with `vite --mode live`. The emulator's port follows
// TYL_FUNCTIONS_EMULATOR_PORT, so a second suite can run beside the first.
const emulatorFunctions = (env: Record<string, string>) =>
  `http://127.0.0.1:${emulatorPort("functions", env)}/demo-tieryourlife/europe-west1`;

const proxyFor = (functionsBase: string) => {
  const to = (name: string) => ({
    target: functionsBase,
    changeOrigin: true,
    rewrite: (path: string) => `/${name}${path}`,
  });
  return {
    "/lists": to("lists"),
    "/boards": to("boards"),
    "/adoptGuestCredits": to("adoptGuestCredits"),
    "/3/search": to("tmdb"),
    "/api": to("web"),
    "/img": to("web"),
  };
};

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  refuseLeakyDebugToken(command, env);
  return {
    plugins: [
      react(),
      keepOutOfBundle([env[DEBUG_TOKEN_VAR], env[LEAKY_DEBUG_TOKEN_VAR]]),
      preloadApp(),
      searchPages(),
      previewShell(),
    ],
    define: { ...debugTokenDefine(command, env), ...buildVersionDefine() },
    server: {
      proxy: proxyFor(env.PROXY_TARGET || emulatorFunctions(env)),
    },
    test: {
      environment: "jsdom",
      setupFiles: ["src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"],
      // Tests that type a whole name key by key take a second alone and five
      // with every worker busy; the default five seconds failed them at random.
      testTimeout: 15_000,
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/main.tsx", "src/test/**", "src/**/*.test.{ts,tsx}"],
        thresholds: {
          lines: 85,
          branches: 85,
          functions: 85,
          statements: 85,
        },
      },
    },
  };
});
