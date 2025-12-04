#!/usr/bin/env node

/**
 * CLI entry point for the aggregator tool
 * Monitors Zcash transactions and verifies anonymous reports
 */

import { Command } from 'commander';
import { config } from 'dotenv';
import { runAggregator, createAggregator } from '../aggregator/index.js';
import { createZcashClient } from '../zcash/index.js';

// Load environment variables
config();

const program = new Command();

program
  .name('aggregator')
  .description('Cross-chain anonymous report aggregator')
  .version('1.0.0');

program
  .command('start')
  .description('Start the aggregator to monitor for reports')
  .option('-p, --poll-interval <ms>', 'Polling interval in milliseconds', '10000')
  .option('-c, --min-confirmations <num>', 'Minimum confirmations required', '1')
  .option('--no-rescan', 'Skip blockchain rescan when importing viewing key')
  .action(async (options) => {
    try {
      // Set environment variables from options
      if (options.pollInterval) {
        process.env.POLL_INTERVAL = options.pollInterval;
      }
      if (options.minConfirmations) {
        process.env.MIN_CONFIRMATIONS = options.minConfirmations;
      }

      console.log('🚀 Starting Cross-Chain Anonymous Report Aggregator...');
      console.log(`   Poll Interval: ${options.pollInterval}ms`);
      console.log(`   Min Confirmations: ${options.minConfirmations}`);
      console.log(`   Rescan: ${options.rescan ? 'enabled' : 'disabled'}`);
      console.log('');

      await runAggregator();
    } catch (error) {
      console.error('❌ Error:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program
  .command('test-connection')
  .description('Test connection to Zcash RPC server')
  .action(async () => {
    try {
      console.log('🔧 Testing Zcash RPC connection...');
      
      const client = createZcashClient();
      const connected = await client.testConnection();
      
      if (connected) {
        console.log('✅ Zcash RPC connection successful');
        
        // Get additional info
        const info = await client.getBlockchainInfo();
        console.log(`   Chain: ${info.chain}`);
        console.log(`   Blocks: ${info.blocks}`);
        console.log(`   Verification Progress: ${(info.verificationprogress * 100).toFixed(2)}%`);
        
        const balance = await client.getBalance();
        console.log(`   Transparent Balance: ${balance.transparent} ZEC`);
        console.log(`   Shielded Balance: ${balance.shielded} ZEC`);
        
      } else {
        console.log('❌ Zcash RPC connection failed');
        process.exit(1);
      }
    } catch (error) {
      console.error('❌ Connection test failed:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program
  .command('import-key <viewing-key>')
  .description('Import viewing key into Zcash wallet')
  .option('--rescan', 'Rescan blockchain after importing key')
  .action(async (viewingKey, options) => {
    try {
      console.log('🔑 Importing viewing key...');
      
      const client = createZcashClient();
      await client.importViewingKey(viewingKey, options.rescan);
      
      console.log('✅ Viewing key imported successfully');
      if (options.rescan) {
        console.log('🔍 Blockchain rescan initiated (this may take a while)');
      }
      
    } catch (error) {
      console.error('❌ Failed to import viewing key:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program
  .command('check-reports')
  .description('Check for reports once without starting monitor')
  .action(async () => {
    try {
      console.log('🔍 Checking for reports...');
      
      const aggregator = await createAggregator();
      const client = createZcashClient();
      
      // Get received notes directly
      const notes = await client.listReceivedNotes(1, true);
      const reportsFound = notes.filter(note => note.memoDecoded !== undefined);
      
      if (reportsFound.length === 0) {
        console.log('📭 No reports found');
      } else {
        console.log(`📨 Found ${reportsFound.length} report(s):`);
        
        for (const note of reportsFound) {
          console.log(`\n   TXID: ${note.txid}`);
          console.log(`   Confirmations: ${note.confirmations}`);
          console.log(`   External Nullifier: ${note.memoDecoded?.externalNullifier}`);
          console.log(`   CID: ${note.memoDecoded?.cid}`);
        }
      }
      
    } catch (error) {
      console.error('❌ Failed to check reports:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program
  .command('config')
  .description('Show current configuration')
  .action(() => {
    console.log('⚙️  Current Configuration:');
    console.log(`   ZCASH_RPC_HOST: ${process.env.ZCASH_RPC_HOST || 'localhost'}`);
    console.log(`   ZCASH_RPC_PORT: ${process.env.ZCASH_RPC_PORT || '18232'}`);
    console.log(`   ZCASH_RPC_USER: ${process.env.ZCASH_RPC_USER || 'user'}`);
    console.log(`   ZCASH_RPC_PASSWORD: ${process.env.ZCASH_RPC_PASSWORD ? '[SET]' : '[NOT SET]'}`);
    console.log(`   AGGREGATOR_VIEWING_KEY: ${process.env.AGGREGATOR_VIEWING_KEY ? '[SET]' : '[NOT SET]'}`);
    console.log(`   AGGREGATOR_PRIVATE_KEY: ${process.env.AGGREGATOR_PRIVATE_KEY ? '[SET]' : '[NOT SET]'}`);
    console.log(`   AGGREGATOR_PUBLIC_KEY: ${process.env.AGGREGATOR_PUBLIC_KEY ? '[SET]' : '[NOT SET]'}`);
    console.log(`   WEB3_STORAGE_TOKEN: ${process.env.WEB3_STORAGE_TOKEN ? '[SET]' : '[NOT SET]'}`);
  });

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Parse command line arguments
program.parse();

// If no command provided, show help
if (!process.argv.slice(2).length) {
  program.outputHelp();
}