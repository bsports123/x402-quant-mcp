#!/usr/bin/env node
import { startStdioServer } from "../src/server.js";

startStdioServer().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
