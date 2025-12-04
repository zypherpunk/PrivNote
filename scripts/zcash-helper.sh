#!/bin/bash

# Zcash Helper Script
# Wrapper for zcash-regtest-setup.sh and zcash-memo-builder.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGTEST_SCRIPT="$SCRIPT_DIR/zcash-regtest-setup.sh"
MEMO_SCRIPT="$SCRIPT_DIR/zcash-memo-builder.sh"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info() {
    echo -e "${BLUE}[INFO]${NC} $1" >&2
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1" >&2
}

usage() {
    cat << EOF
Usage: $0 COMMAND [OPTIONS]

Zcash regtest helper - wrapper for setup and memo operations.

COMMANDS:
    setup           Complete regtest setup (node + wallet)
    start           Start regtest node
    stop            Stop regtest node
    status          Show node and wallet status
    create-address  Create new Sapling address
    fund ADDRESS    Fund address with coinbase
    send-memo       Send memo transaction
    export-keys     Export all keys
    import-key KEY  Import viewing/spending key
    mine [N]        Mine N blocks (default: 1)
    reset           Reset all regtest data
    logs            Show recent logs

MEMO COMMAND:
    send-memo FROM_ADDR TO_ADDR MEMO_JSON [--amount AMOUNT]

EXAMPLES:
    # Complete setup
    $0 setup
    
    # Create and fund address
    $0 create-address
    $0 fund zregtestsapling1...
    
    # Send memo transaction
    $0 send-memo zregtestfrom... zregtestto... '{"cid":"bafy...","nullifierHash":"0x123..."}'
    
    # Quick status check
    $0 status

For detailed options, use:
    $REGTEST_SCRIPT --help
    $MEMO_SCRIPT --help

EOF
}

# Check if scripts exist
check_scripts() {
    if [[ ! -f "$REGTEST_SCRIPT" ]]; then
        log_error "Regtest script not found: $REGTEST_SCRIPT"
        exit 1
    fi
    
    if [[ ! -f "$MEMO_SCRIPT" ]]; then
        log_error "Memo script not found: $MEMO_SCRIPT"
        exit 1
    fi
    
    if [[ ! -x "$REGTEST_SCRIPT" ]]; then
        chmod +x "$REGTEST_SCRIPT"
    fi
    
    if [[ ! -x "$MEMO_SCRIPT" ]]; then
        chmod +x "$MEMO_SCRIPT"
    fi
}

main() {
    check_scripts
    
    if [[ $# -eq 0 ]]; then
        usage
        exit 1
    fi
    
    local command="$1"
    shift
    
    case "$command" in
        setup|start|stop|status|create-address|export-keys|mine|reset|logs)
            "$REGTEST_SCRIPT" "$command" "$@"
            ;;
        fund)
            if [[ $# -eq 0 ]]; then
                log_error "Address required for fund command"
                exit 1
            fi
            "$REGTEST_SCRIPT" fund-address -a "$1"
            ;;
        import-key)
            if [[ $# -eq 0 ]]; then
                log_error "Key required for import-key command"
                exit 1
            fi
            "$REGTEST_SCRIPT" import-keys -k "$1"
            ;;
        send-memo)
            if [[ $# -lt 3 ]]; then
                log_error "send-memo requires: FROM_ADDR TO_ADDR MEMO_JSON"
                exit 1
            fi
            "$MEMO_SCRIPT" "$@"
            ;;
        -h|--help|help)
            usage
            ;;
        *)
            log_error "Unknown command: $command"
            usage
            exit 1
            ;;
    esac
}

main "$@"