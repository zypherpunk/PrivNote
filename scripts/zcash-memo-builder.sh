#!/bin/bash

# Zcash Memo Builder Shell Script
# Constructs and sends z_sendmany commands with memo data
# Supports regtest network validation and error checking

set -euo pipefail

# Configuration defaults
ZCASH_CLI="${ZCASH_CLI:-zcash-cli}"
ZCASH_CONF="${ZCASH_CONF:-$HOME/.zcash/zcash.conf}"
NETWORK="${ZCASH_NETWORK:-regtest}"
DEFAULT_AMOUNT="0.0001"
MAX_MEMO_SIZE=512

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Logging functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1" >&2
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1" >&2
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1" >&2
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1" >&2
}

# Usage information
usage() {
    cat << EOF
Usage: $0 [OPTIONS] FROM_ADDRESS TO_ADDRESS MEMO_JSON

Send a Zcash Sapling transaction with memo data.

ARGUMENTS:
    FROM_ADDRESS    Source Sapling address (z-address)
    TO_ADDRESS      Destination Sapling address (z-address)
    MEMO_JSON       JSON memo data (will be hex-encoded)

OPTIONS:
    -a, --amount AMOUNT     Transaction amount (default: $DEFAULT_AMOUNT)
    -n, --network NETWORK   Network to use (regtest, testnet, mainnet) (default: $NETWORK)
    -c, --config FILE       Zcash configuration file (default: $ZCASH_CONF)
    -d, --dry-run          Show command without executing
    -v, --verbose          Enable verbose output
    -h, --help             Show this help message

ENVIRONMENT VARIABLES:
    ZCASH_CLI              Path to zcash-cli binary
    ZCASH_CONF             Path to zcash.conf file
    ZCASH_NETWORK          Network to use (regtest, testnet, mainnet)
    ZCASH_RPC_USER         RPC username (if not in config file)
    ZCASH_RPC_PASSWORD     RPC password (if not in config file)
    ZCASH_RPC_HOST         RPC host (default: localhost)
    ZCASH_RPC_PORT         RPC port (default: 18232 for regtest)

EXAMPLES:
    # Send memo with default amount
    $0 zregtestfrom... zregtestto... '{"cid":"bafy...","nullifierHash":"0x123..."}'
    
    # Send with custom amount
    $0 -a 0.001 zregtestfrom... zregtestto... '{"cid":"bafy..."}'
    
    # Dry run to see command
    $0 --dry-run zregtestfrom... zregtestto... '{"cid":"bafy..."}'

EOF
}

# Validate Zcash CLI availability and network
validate_zcash_setup() {
    log_info "Validating Zcash setup..."
    
    # Check if zcash-cli is available
    if ! command -v "$ZCASH_CLI" &> /dev/null; then
        log_error "zcash-cli not found at: $ZCASH_CLI"
        log_error "Please install Zcash or set ZCASH_CLI environment variable"
        return 1
    fi
    
    # Check network connectivity
    if ! "$ZCASH_CLI" getinfo &> /dev/null; then
        log_error "Cannot connect to zcashd. Is the daemon running?"
        log_error "For regtest: zcashd -regtest -daemon"
        return 1
    fi
    
    # Validate network matches
    local current_network
    current_network=$("$ZCASH_CLI" getblockchaininfo | grep -o '"chain":"[^"]*"' | cut -d'"' -f4)
    
    if [[ "$current_network" != "$NETWORK" ]]; then
        log_error "Network mismatch: zcashd is running on '$current_network', but script expects '$NETWORK'"
        return 1
    fi
    
    log_success "Zcash setup validated (network: $current_network)"
    return 0
}

# Validate Sapling address format
validate_sapling_address() {
    local address="$1"
    local address_type="$2"
    
    # Check if address starts with appropriate prefix
    case "$NETWORK" in
        "regtest")
            if [[ ! "$address" =~ ^zregtestsapling1 ]]; then
                log_error "Invalid $address_type address for regtest: $address"
                log_error "Regtest Sapling addresses should start with 'zregtestsapling1'"
                return 1
            fi
            ;;
        "testnet")
            if [[ ! "$address" =~ ^ztestsapling1 ]]; then
                log_error "Invalid $address_type address for testnet: $address"
                log_error "Testnet Sapling addresses should start with 'ztestsapling1'"
                return 1
            fi
            ;;
        "mainnet")
            if [[ ! "$address" =~ ^zs1 ]]; then
                log_error "Invalid $address_type address for mainnet: $address"
                log_error "Mainnet Sapling addresses should start with 'zs1'"
                return 1
            fi
            ;;
    esac
    
    # Validate address with zcash-cli
    if ! "$ZCASH_CLI" validateaddress "$address" | grep -q '"isvalid": true'; then
        log_error "Invalid $address_type address: $address"
        return 1
    fi
    
    return 0
}

# Validate and hex-encode memo JSON
prepare_memo() {
    local memo_json="$1"
    
    log_info "Preparing memo data..."
    
    # Validate JSON format
    if ! echo "$memo_json" | jq . &> /dev/null; then
        log_error "Invalid JSON format in memo"
        return 1
    fi
    
    # Check required fields
    local required_fields=("cid" "nullifierHash" "signalHash" "externalNullifier")
    for field in "${required_fields[@]}"; do
        if ! echo "$memo_json" | jq -e ".$field" &> /dev/null; then
            log_error "Missing required field in memo: $field"
            return 1
        fi
    done
    
    # Hex encode the memo
    local hex_memo
    hex_memo=$(echo -n "$memo_json" | xxd -p | tr -d '\n')
    
    # Check memo size
    local memo_size
    memo_size=$((${#hex_memo} / 2))
    
    if [[ $memo_size -gt $MAX_MEMO_SIZE ]]; then
        log_error "Memo size ($memo_size bytes) exceeds maximum ($MAX_MEMO_SIZE bytes)"
        log_error "Consider using IPFS fallback for large memos"
        return 1
    fi
    
    log_info "Memo prepared: $memo_size bytes"
    echo "$hex_memo"
    return 0
}

# Check account balance
check_balance() {
    local from_address="$1"
    local amount="$2"
    
    log_info "Checking balance for address: ${from_address:0:20}..."
    
    # Get balance for the address
    local balance
    balance=$("$ZCASH_CLI" z_getbalance "$from_address" 2>/dev/null || echo "0")
    
    # Compare with required amount (using bc for decimal comparison)
    if command -v bc &> /dev/null; then
        if [[ $(echo "$balance < $amount" | bc -l) -eq 1 ]]; then
            log_error "Insufficient balance: $balance ZEC (need: $amount ZEC)"
            if [[ "$NETWORK" == "regtest" ]]; then
                log_info "For regtest, generate blocks and shield coinbase:"
                log_info "  zcash-cli generate 101"
                log_info "  zcash-cli z_shieldcoinbase '*' $from_address"
                log_info "  zcash-cli generate 1"
            fi
            return 1
        fi
    else
        log_warn "bc not available, skipping balance check"
    fi
    
    log_success "Balance check passed: $balance ZEC"
    return 0
}

# Construct and execute z_sendmany command
send_memo_transaction() {
    local from_address="$1"
    local to_address="$2"
    local amount="$3"
    local hex_memo="$4"
    local dry_run="$5"
    
    # Construct z_sendmany JSON payload
    local json_payload
    json_payload=$(jq -n \
        --arg address "$to_address" \
        --arg amount "$amount" \
        --arg memo "$hex_memo" \
        '[{address: $address, amount: ($amount | tonumber), memo: $memo}]')
    
    # Construct full command
    local cmd=("$ZCASH_CLI" "z_sendmany" "$from_address" "$json_payload")
    
    if [[ "$dry_run" == "true" ]]; then
        log_info "Dry run - would execute:"
        echo "${cmd[@]}"
        return 0
    fi
    
    log_info "Sending transaction..."
    
    # Execute command and capture output
    local result
    if result=$("${cmd[@]}" 2>&1); then
        log_success "Transaction submitted successfully"
        log_info "Operation ID: $result"
        
        # Wait for operation to complete
        log_info "Waiting for operation to complete..."
        local status
        local attempts=0
        local max_attempts=30
        
        while [[ $attempts -lt $max_attempts ]]; do
            status=$("$ZCASH_CLI" z_getoperationstatus "[$result]" 2>/dev/null | jq -r '.[0].status' 2>/dev/null || echo "unknown")
            
            case "$status" in
                "success")
                    local txid
                    txid=$("$ZCASH_CLI" z_getoperationstatus "[$result]" | jq -r '.[0].result.txid')
                    log_success "Transaction completed successfully"
                    log_info "Transaction ID: $txid"
                    return 0
                    ;;
                "failed")
                    local error
                    error=$("$ZCASH_CLI" z_getoperationstatus "[$result]" | jq -r '.[0].error.message')
                    log_error "Transaction failed: $error"
                    return 1
                    ;;
                "executing")
                    log_info "Transaction executing... (attempt $((attempts + 1))/$max_attempts)"
                    ;;
            esac
            
            sleep 2
            ((attempts++))
        done
        
        log_error "Transaction timed out after $max_attempts attempts"
        return 1
    else
        log_error "Failed to submit transaction: $result"
        return 1
    fi
}

# Main function
main() {
    local from_address=""
    local to_address=""
    local memo_json=""
    local amount="$DEFAULT_AMOUNT"
    local dry_run="false"
    local verbose="false"
    
    # Parse command line arguments
    while [[ $# -gt 0 ]]; do
        case $1 in
            -a|--amount)
                amount="$2"
                shift 2
                ;;
            -n|--network)
                NETWORK="$2"
                shift 2
                ;;
            -c|--config)
                ZCASH_CONF="$2"
                shift 2
                ;;
            -d|--dry-run)
                dry_run="true"
                shift
                ;;
            -v|--verbose)
                verbose="true"
                shift
                ;;
            -h|--help)
                usage
                exit 0
                ;;
            -*)
                log_error "Unknown option: $1"
                usage
                exit 1
                ;;
            *)
                if [[ -z "$from_address" ]]; then
                    from_address="$1"
                elif [[ -z "$to_address" ]]; then
                    to_address="$1"
                elif [[ -z "$memo_json" ]]; then
                    memo_json="$1"
                else
                    log_error "Too many arguments"
                    usage
                    exit 1
                fi
                shift
                ;;
        esac
    done
    
    # Validate required arguments
    if [[ -z "$from_address" || -z "$to_address" || -z "$memo_json" ]]; then
        log_error "Missing required arguments"
        usage
        exit 1
    fi
    
    # Enable verbose output if requested
    if [[ "$verbose" == "true" ]]; then
        set -x
    fi
    
    log_info "Starting Zcash memo transaction..."
    log_info "Network: $NETWORK"
    log_info "Amount: $amount ZEC"
    log_info "From: ${from_address:0:20}..."
    log_info "To: ${to_address:0:20}..."
    
    # Validate setup
    if ! validate_zcash_setup; then
        exit 1
    fi
    
    # Validate addresses
    if ! validate_sapling_address "$from_address" "source"; then
        exit 1
    fi
    
    if ! validate_sapling_address "$to_address" "destination"; then
        exit 1
    fi
    
    # Prepare memo
    local hex_memo
    if ! hex_memo=$(prepare_memo "$memo_json"); then
        exit 1
    fi
    
    # Check balance (skip for dry run)
    if [[ "$dry_run" != "true" ]]; then
        if ! check_balance "$from_address" "$amount"; then
            exit 1
        fi
    fi
    
    # Send transaction
    if ! send_memo_transaction "$from_address" "$to_address" "$amount" "$hex_memo" "$dry_run"; then
        exit 1
    fi
    
    log_success "Memo transaction completed successfully!"
}

# Check dependencies
check_dependencies() {
    local missing_deps=()
    
    # Check for required commands
    for cmd in jq xxd; do
        if ! command -v "$cmd" &> /dev/null; then
            missing_deps+=("$cmd")
        fi
    done
    
    if [[ ${#missing_deps[@]} -gt 0 ]]; then
        log_error "Missing required dependencies: ${missing_deps[*]}"
        log_error "Please install missing dependencies:"
        for dep in "${missing_deps[@]}"; do
            case "$dep" in
                "jq")
                    log_error "  - jq: https://stedolan.github.io/jq/download/"
                    ;;
                "xxd")
                    log_error "  - xxd: usually part of vim package"
                    ;;
            esac
        done
        exit 1
    fi
}

# Run dependency check and main function
check_dependencies
main "$@"