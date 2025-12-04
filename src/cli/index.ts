#!/usr/bin/env node

/**
 * CLI entry point for the cross-chain anonymous reporting system
 */

import { ReporterCLI } from './reporter.js';

// Create and run the CLI
const cli = new ReporterCLI();
cli.run();