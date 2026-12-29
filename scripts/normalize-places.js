#!/usr/bin/env node
/**
 * Normalize + identity-dedupe the curated catalog.
 * Kept as an alias of organize-catalog so older docs/scripts still work.
 */
const { organizeCatalog } = require("./organize-catalog");

const report = organizeCatalog({ dryRun: process.argv.includes("--dry-run") });
console.log(JSON.stringify(report, null, 2));
if (report.invalid) process.exit(1);
