# Zcash Integration Scripts

This directory contains shell scripts for managing Zcash regtest operations and memo transactions.

## Scripts Overview

### `zcash-helper.sh` (Main Entry Point)
Wrapper script that provides a unified interface for all Zcash operations.

```bash
# Complete setup
./zcash-helper.sh setup

# Quick status check
./zcash-helper.sh status

# Send memo transaction
./zcash-helper.sh send-memo zregtestfrom... zregtestto... '{"cid":"bafy...","nullifierHash":"0x123..."}'
```

### `zcash-regtest-setup.sh`
Comprehensive regtest node management and wallet setup.

**Features:**
- Start/stop zcashd regtest node
- Create and manage Sapling addresses
- Fund addresses with coinbase
- Export/import viewing and spending keys
- Mine blocks for testing
- Reset regtest data

### `zcash-memo-builder.sh`
Constructs and sends Zcash Sapling transactions with memo data.

**Features:**
- JSON memo construction and validation
- Hex encoding for z_sendmany compatibility
- Memo size validation (≤ 512 bytes)
- Transaction execution with error checking
- Sapling address validation

## Quick Start

1. **Initial Setup:**
   ```bash
   ./zcash-helper.sh setup
   ```
   This will:
   - Create zcash.conf with regtest settings
   - Start zcashd regtest node
   - Create initial Sapling address
   - Fund address with coinbase

2. **Create Additional Addresses:**
   ```bash
   ./zcash-helper.sh create-address
   ```

3. **Export Keys (for aggregator setup):**
   ```bash
   ./zcash-helper.sh export-keys
   ```

4. **Send Memo Transaction:**
   ```bash
   ./zcash-helper.sh send-memo \
     zregtestsapling1from... \
     zregtestsapling1to... \
     '{"cid":"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi","nullifierHash":"0x1234567890abcdef...","signalHash":"0xfedcba0987654321...","externalNullifier":"report-system-v1"}'
   ```

## Dependencies

- **zcashd** and **zcash-cli**: Zcash node and CLI tools
- **jq**: JSON processing
- **xxd**: Hex encoding (usually part of vim package)

Install Zcash from: https://z.cash/download/

## Configuration

Scripts use environment variables for configuration:

```bash
export ZCASH_CLI="/usr/local/bin/zcash-cli"
export ZCASHD="/usr/local/bin/zcashd"
export ZCASH_DIR="$HOME/.zcash"
export ZCASH_NETWORK="regtest"
```

## Common Operations

### Node Management
```bash
# Start node
./zcash-helper.sh start

# Stop node
./zcash-helper.sh stop

# Check status
./zcash-helper.sh status

# View logs
./zcash-helper.sh logs
```

### Address Management
```bash
# Create new address
./zcash-helper.sh create-address

# Fund address
./zcash-helper.sh fund zregtestsapling1...

# Export all keys
./zcash-helper.sh export-keys

# Import viewing key (for aggregator)
./zcash-helper.sh import-key zxviews1...
```

### Mining
```bash
# Mine 1 block
./zcash-helper.sh mine

# Mine 10 blocks
./zcash-helper.sh mine 10
```

### Reset
```bash
# Reset all regtest data (with confirmation)
./zcash-helper.sh reset

# Force reset without confirmation
./zcash-regtest-setup.sh reset --force
```

## Memo Format

Memos must be valid JSON with required fields:

```json
{
  "cid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
  "nullifierHash": "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
  "signalHash": "0xfedcba0987654321fedcba0987654321fedcba0987654321fedcba0987654321",
  "externalNullifier": "report-system-v1"
}
```

**Size Limit:** 512 bytes when hex-encoded. Larger memos should use IPFS fallback (handled by TypeScript memo builder).

## Error Handling

Scripts include comprehensive error checking:
- Network connectivity validation
- Address format validation
- Balance checking before transactions
- Operation status monitoring
- Graceful failure with actionable error messages

## Integration with TypeScript Code

These scripts complement the TypeScript memo builder (`src/zcash/memo.ts`):

1. **TypeScript**: Constructs and validates memo JSON
2. **Shell Scripts**: Execute actual Zcash transactions
3. **Integration**: Use both together for complete workflow

Example integration:
```typescript
import { buildMemo } from '../src/zcash/memo.js';

// Build memo with TypeScript
const memoResult = await buildMemo(memoData, ipfsClient);

// Execute with shell script
execSync(`./scripts/zcash-helper.sh send-memo ${fromAddr} ${toAddr} '${memoResult.memo}'`);
```