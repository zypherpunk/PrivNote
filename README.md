# PrivNote

A privacy-preserving reporting system using Zcash Sapling shielded transactions and Mina Protocol zkApps for secure, anonymous report submission and verification.

## Overview

This system enables reporters to submit encrypted reports anonymously through Zcash while allowing aggregators to verify and record submissions on Mina Protocol. The architecture separates concerns between report submission (Zcash + IPFS), manual verification (aggregator tools), and permanent recording (Mina zkApp).

### System Flow

1. **Reporter**: Encrypts report → uploads to IPFS → embeds commitments in Zcash memo → sends shielded transaction
2. **Aggregator**: Monitors Zcash transactions → decrypts memos → fetches and verifies reports → manually approves → records nullifier on Mina
3. **Verification**: On-chain nullifier storage prevents double-spending while maintaining reporter anonymity

## Architecture

- **Reporter CLI**: Encrypts reports, generates cryptographic commitments, uploads to IPFS
- **Zcash Integration**: Embeds commitments in Sapling transaction memos for anonymous submission
- **Aggregator Tool**: Monitors transactions, decrypts memos, verifies reports with manual approval
- **Mina zkApp**: Records verified nullifiers on-chain to prevent double-spending

## Prerequisites

### System Requirements

- **Operating System**: Linux, macOS, or Windows (WSL recommended for Windows)
- **RAM**: Minimum 4GB (8GB recommended for Mina compilation)
- **Disk Space**: 2GB for dependencies and blockchain data
- **Network**: Stable internet connection for IPFS and blockchain operations

### Required Software Installation

#### 1. Node.js (v18 or higher)

**Using Node Version Manager (Recommended):**
```bash
# Install nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.bashrc

# Install and use Node.js 18
nvm install 18
nvm use 18
nvm alias default 18
```

**Direct Installation:**
- **Ubuntu/Debian**: `sudo apt update && sudo apt install nodejs npm`
- **macOS**: `brew install node` or download from https://nodejs.org/
- **Windows**: Download from https://nodejs.org/

#### 2. Zcash Daemon

**Ubuntu/Debian:**
```bash
# Add Zcash repository
wget -qO - https://apt.z.cash/zcash.asc | sudo apt-key add -
echo "deb [arch=amd64] https://apt.z.cash/ stretch main" | sudo tee /etc/apt/sources.list.d/zcash.list
sudo apt update && sudo apt install zcash
```

**macOS:**
```bash
# Using Homebrew
brew tap zcash/zcash
brew install zcash
```

**Build from Source:**
Follow the comprehensive guide at: https://zcash.readthedocs.io/en/latest/rtd_pages/build.html

**Verify Installation:**
```bash
zcashd --version
zcash-cli --version
```

#### 3. Mina Protocol Tools

**Install Mina CLI:**
```bash
npm install -g @minaprotocol/mina-cli@latest
```

**Verify Installation:**
```bash
mina --version
```

**Additional Dependencies:**
```bash
# Install jq for JSON processing (required by scripts)
# Ubuntu/Debian:
sudo apt install jq

# macOS:
brew install jq
```

#### 4. Python and UV (Optional - for extended tooling)

**Install UV Package Manager:**
```bash
# Linux/macOS:
curl -LsSf https://astral.sh/uv/install.sh | sh

# Or via pip:
pip install uv
```

**Verify Installation:**
```bash
uv --version
```

## Installation and Setup

### 1. Clone and Install Dependencies

```bash
# Clone the repository
git clone <repository-url>
cd privnote

# Install Node.js dependencies
npm install

# Build the project
npm run build
```

### 2. Environment Configuration

```bash
# Copy the environment template
cp .env.template .env

# Edit the configuration file
nano .env  # or use your preferred editor
```

**Required Environment Variables:**
- `ZCASH_RPC_USER` and `ZCASH_RPC_PASSWORD`: Zcash RPC credentials
- `AGGREGATOR_SAPLING_ADDRESS`: Zcash Sapling address for receiving reports
- `AGGREGATOR_VIEWING_KEY`: Viewing key for decrypting incoming transactions
- `AGGREGATOR_PRIVATE_KEY` and `AGGREGATOR_PUBLIC_KEY`: Encryption key pair
- `WEB3_STORAGE_TOKEN`: IPFS storage API token
- `MINA_PRIVATE_KEY` and `MINA_PUBLIC_KEY`: Mina account keys
- `REPORTER_SECRET`: Random secret for nullifier generation

### 3. Zcash Regtest Setup

#### Automated Setup (Recommended)

```bash
# Use the provided setup script for complete automation
./scripts/zcash-regtest-setup.sh setup

# Check status
./scripts/zcash-regtest-setup.sh status
```

#### Manual Setup

```bash
# Start zcashd in regtest mode
zcashd -regtest -daemon

# Wait for startup (check with zcash-cli getinfo)
sleep 10

# Generate initial blocks for coinbase maturity
zcash-cli generate 101

# Create Sapling address for aggregator
AGGREGATOR_ADDRESS=$(zcash-cli z_getnewaddress sapling)
echo "Aggregator Address: $AGGREGATOR_ADDRESS"

# Export viewing key
VIEWING_KEY=$(zcash-cli z_exportviewingkey "$AGGREGATOR_ADDRESS")
echo "Viewing Key: $VIEWING_KEY"

# Fund the address with coinbase
OPERATION_ID=$(zcash-cli z_shieldcoinbase "*" "$AGGREGATOR_ADDRESS")
echo "Shield Operation: $OPERATION_ID"

# Wait for operation completion and mine confirmation block
sleep 5
zcash-cli generate 1

# Verify balance
zcash-cli z_getbalance "$AGGREGATOR_ADDRESS"
```

#### Sapling Address Creation Steps

1. **Generate Address**: `zcash-cli z_getnewaddress sapling`
2. **Export Keys**: 
   - Viewing Key: `zcash-cli z_exportviewingkey "address"`
   - Spending Key: `zcash-cli z_exportkey "address"`
3. **Fund Address**: Use `z_shieldcoinbase` to move coinbase to Sapling
4. **Verify Setup**: Check balance with `z_getbalance`

### 4. IPFS Storage Setup

#### Get Web3.Storage Token

1. Visit https://web3.storage/
2. Sign up for a free account
3. Navigate to "API Tokens" in your dashboard
4. Create a new token with appropriate permissions
5. Copy the token to `WEB3_STORAGE_TOKEN` in your `.env` file

#### Verify IPFS Access

```bash
# Test IPFS upload (after building the project)
node -e "
const { uploadToIPFS } = require('./build/ipfs/upload.js');
uploadToIPFS('test content', process.env.WEB3_STORAGE_TOKEN)
  .then(cid => console.log('Test upload successful:', cid))
  .catch(err => console.error('IPFS test failed:', err));
"
```

### 5. Mina Development Setup

#### Generate Mina Keypair

```bash
# Generate new keypair
mina-generate-keypair --privkey-path mina-private.key

# The command will output:
# Public key: B62q... (copy to MINA_PUBLIC_KEY)
# Private key is saved to mina-private.key (copy contents to MINA_PRIVATE_KEY)

# View the private key
cat mina-private.key
```

#### Compile zkApp

```bash
# Compile the Mina zkApp contract
npm run zkapp:compile

# This will compile the ReportRegistry contract
# Output should show successful compilation
```

#### Deploy zkApp (Optional for Development)

```bash
# Deploy to Mina devnet (requires funded account)
npm run zkapp:deploy

# Note: Deployment requires MINA account to have funds on devnet
# Get devnet funds from: https://faucet.minaprotocol.com/
```

### 6. Generate Encryption Keys

```bash
# Generate libsodium key pair for report encryption
node -e "
const sodium = require('libsodium-wrappers');
sodium.ready.then(() => {
  const keypair = sodium.crypto_box_keypair();
  console.log('Private Key:', sodium.to_hex(keypair.privateKey));
  console.log('Public Key:', sodium.to_hex(keypair.publicKey));
});
"
```

## Complete End-to-End Workflow

### Reporter Workflow

#### 1. Prepare Report

```bash
# Create a sample report file
cat > sample-report.json << EOF
{
  "timestamp": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "reportType": "incident",
  "content": "Sample incident report content",
  "metadata": {
    "version": "1.0",
    "schema": "report-v1"
  }
}
EOF
```

#### 2. Submit Report

```bash
# Submit report using the reporter CLI
node build/cli/reporter.js --report sample-report.json

# The process will:
# 1. Encrypt the report with aggregator's public key
# 2. Upload encrypted report to IPFS
# 3. Generate nullifier and signal hashes
# 4. Create memo JSON with commitments
# 5. Build and send Zcash transaction with memo
```

#### 3. Verify Submission

```bash
# Check transaction was sent
zcash-cli z_listreceivedbyaddress "$AGGREGATOR_ADDRESS"

# Mine a block to confirm transaction
zcash-cli generate 1
```

### Aggregator Workflow

#### 1. Monitor for Reports

```bash
# Start monitoring for incoming reports
node build/cli/aggregator.js --monitor

# This will:
# 1. Poll for new shielded transactions
# 2. Decrypt and parse memos
# 3. Display found reports for review
```

#### 2. Process Reports

```bash
# Process pending reports with manual approval
node build/cli/aggregator.js --process

# For each report, the system will:
# 1. Fetch encrypted payload from IPFS
# 2. Decrypt and verify cryptographic commitments
# 3. Display report summary (without content)
# 4. Wait for manual approval (approve/reject)
# 5. Record approved nullifiers on Mina (if implemented)
```

#### 3. Manual Approval Process

When processing reports, you'll see prompts like:
```
Report Summary:
  CID: bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi
  Nullifier: 0x1234567890abcdef...
  Signal Hash: 0xfedcba0987654321...
  External Nullifier: report-system-v1

Verification Status: ✓ All commitments valid

Approve this report? (approve/reject):
```

Type `approve` to record the nullifier on-chain, or `reject` to discard.

### Development and Testing

#### Build Commands

```bash
# Build TypeScript to JavaScript
npm run build

# Watch mode for development
npm run dev

# Run tests
npm test
```

#### Zcash Regtest Management

```bash
# Start regtest node
./scripts/zcash-regtest-setup.sh start

# Stop regtest node
./scripts/zcash-regtest-setup.sh stop

# Check status
./scripts/zcash-regtest-setup.sh status

# Create new address
./scripts/zcash-regtest-setup.sh create-address

# Fund address
./scripts/zcash-regtest-setup.sh fund-address -a zregtestsapling1...

# Mine blocks
./scripts/zcash-regtest-setup.sh mine -n 10

# Export all keys
./scripts/zcash-regtest-setup.sh export-keys

# Reset all data
./scripts/zcash-regtest-setup.sh reset --force
```

#### Helper Scripts

```bash
# Quick setup and operations
./scripts/zcash-helper.sh setup          # Complete setup
./scripts/zcash-helper.sh status         # Check status
./scripts/zcash-helper.sh create-address # Create address
./scripts/zcash-helper.sh fund ADDRESS   # Fund address
./scripts/zcash-helper.sh mine 5         # Mine 5 blocks

# Send memo transaction
./scripts/zcash-helper.sh send-memo \
  zregtestfrom... zregtestto... \
  '{"cid":"bafy...","nullifierHash":"0x123...","signalHash":"0xabc...","externalNullifier":"report-system-v1"}'
```

## Troubleshooting

### Common Issues

#### Zcash Connection Issues

```bash
# Check if zcashd is running
ps aux | grep zcashd

# Check RPC connection
zcash-cli getinfo

# Check regtest data directory
ls -la ~/.zcash/regtest/

# View logs
tail -f ~/.zcash/regtest/debug.log
```

#### IPFS Upload Failures

```bash
# Verify Web3.Storage token
curl -H "Authorization: Bearer $WEB3_STORAGE_TOKEN" \
     https://api.web3.storage/user/account

# Test network connectivity
ping w3s.link

# Check token permissions in Web3.Storage dashboard
```

#### Mina Compilation Issues

```bash
# Clear o1js cache
rm -rf ~/.cache/o1js

# Reinstall o1js
npm uninstall o1js && npm install o1js@latest

# Check Node.js version (must be 18+)
node --version
```

#### Environment Variable Issues

```bash
# Validate all required variables are set
node -e "
const required = [
  'ZCASH_RPC_USER', 'ZCASH_RPC_PASSWORD',
  'AGGREGATOR_SAPLING_ADDRESS', 'AGGREGATOR_VIEWING_KEY',
  'AGGREGATOR_PRIVATE_KEY', 'AGGREGATOR_PUBLIC_KEY',
  'WEB3_STORAGE_TOKEN', 'MINA_PRIVATE_KEY', 'MINA_PUBLIC_KEY'
];
const missing = required.filter(key => !process.env[key]);
if (missing.length) {
  console.error('Missing environment variables:', missing);
  process.exit(1);
} else {
  console.log('All required environment variables are set');
}
"
```

### Error Resolution

#### "Connection refused" errors

1. Ensure zcashd is running: `zcashd -regtest -daemon`
2. Wait for startup: `sleep 10`
3. Test connection: `zcash-cli getinfo`

#### "Insufficient funds" errors

1. Generate blocks: `zcash-cli generate 101`
2. Shield coinbase: `zcash-cli z_shieldcoinbase "*" "address"`
3. Confirm transaction: `zcash-cli generate 1`

#### "Invalid memo size" errors

1. Check memo JSON size: should be ≤ 512 bytes when hex-encoded
2. System automatically falls back to IPFS storage for large memos
3. Verify IPFS connectivity if fallback fails

## Security Considerations

### Development vs Production

**Development (Current Implementation):**
- Uses regtest/devnet networks
- Manual approval process
- Single aggregator setup
- Basic key management

**Production Considerations:**
- Use mainnet with proper security measures
- Implement threshold decryption for viewing keys
- Add automated verification pipelines
- Use hardware security modules (HSM) for key storage
- Implement proper audit logging
- Add rate limiting and spam protection

### Key Management Best Practices

1. **Never commit secrets to version control**
2. **Use environment variables for all sensitive data**
3. **Generate fresh reporter secrets for each session**
4. **Rotate encryption keys periodically**
5. **Use secure backup procedures for critical keys**
6. **Implement proper access controls for aggregator systems**

### Network Security

1. **Use HTTPS endpoints for all external API calls**
2. **Validate all input data and API responses**
3. **Implement proper error handling without information leakage**
4. **Use secure communication channels between components**
5. **Monitor for suspicious activity and failed operations**

## Documentation

- [Requirements Document](.kiro/specs/cross-chain-anonymous-reports/requirements.md) - Detailed system requirements
- [Design Document](.kiro/specs/cross-chain-anonymous-reports/design.md) - Architecture and component design
- [Implementation Tasks](.kiro/specs/cross-chain-anonymous-reports/tasks.md) - Development task breakdown
- [Production Notes](src/mina/ProductionNotes.md) - Production deployment considerations

## License

MIT License - see LICENSE file for details.

## Contributing

1. Read the requirements and design documents before contributing
2. Follow the implementation plan in the tasks document for structured development
3. Ensure all tests pass before submitting changes
4. Follow security best practices for any cryptographic code
5. Update documentation for any new features or changes

## Support

For issues and questions:
1. Check the troubleshooting section above
2. Review the authoritative documentation links
3. Examine the existing test cases for usage examples
4. Consult the design document for architectural decisions