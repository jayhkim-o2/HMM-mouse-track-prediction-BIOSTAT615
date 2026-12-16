// Vite config for the researcher dashboard.
// `base` must match where GitHub Pages serves it; a wrong base is the usual cause of a blank page.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/HMM-mouse-track-prediction-BIOSTAT615/dashboard/",
  plugins: [react()],
  // The dashboard imports the shared math straight from ../core (never a copy).
  server: { fs: { allow: [".."] } },
});
