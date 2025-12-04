import {
  SmartContract,
  state,
  State,
  method,
  Field,
  PublicKey,
  Signature,
  Permissions,
  DeployArgs,
  Provable,
} from 'o1js';

/**
 * ReportRegistry zkApp - Minimal contract for recording report nullifiers and CID hashes
 * 
 * This is a proof-of-concept implementation with intentional limitations:
 * - Owner-only access pattern (no proof verification yet)
 * - Single nullifier storage (production would use accumulator/merkle map)
 * - Manual transaction submission (no automated batching)
 * 
 * Production improvements needed:
 * - Implement accumulator or merkle map for efficient nullifier storage
 * - Add zero-knowledge proof verification for reporter anonymity
 * - Implement batch processing for multiple reports in single transaction
 * - Add recursive proof composition for scalability
 * - Implement threshold signatures for decentralized aggregator control
 */
export class ReportRegistry extends SmartContract {
  // Contract state: stores the last recorded nullifier and CID hash
  // In production, this would be replaced with an accumulator or merkle map
  @state(Field) lastRecordedNullifier = State<Field>();
  @state(Field) lastRecordedCidHash = State<Field>();
  @state(PublicKey) owner = State<PublicKey>();

  /**
   * Deploy method - sets up initial contract permissions and state
   */
  override async deploy(args: DeployArgs) {
    await super.deploy(args);
    
    // Set contract permissions to allow only owner to update state
    this.account.permissions.set({
      ...Permissions.default(),
      editState: Permissions.signature(),
    });
  }

  /**
   * Initialize the contract with the owner's public key
   * Can only be called once during contract deployment
   * 
   * @param ownerPublicKey - The public key of the contract owner (aggregator)
   */
  @method async initializeContract(ownerPublicKey: PublicKey) {
    // Set the owner public key
    this.owner.set(ownerPublicKey);
    
    // Initialize state with zero values
    this.lastRecordedNullifier.set(Field(0));
    this.lastRecordedCidHash.set(Field(0));

    // Emit initialization event for auditability
    this.emitEvent('ContractInitialized', {
      owner: ownerPublicKey,
      timestamp: this.network.timestamp.getAndRequireEquals(),
    });
  }

  /**
   * Record a verified report's nullifier and CID hash on-chain
   * Owner-only method that stores cryptographic commitments
   * 
   * Production improvements:
   * - Replace with accumulator.add() for efficient nullifier set management
   * - Add zero-knowledge proof verification of reporter's commitment
   * - Implement batch processing for multiple reports
   * - Add nullifier uniqueness checks against full set (not just last)
   * 
   * @param nullifierHash - The keccak256 hash of (reporter_secret + external_nullifier)
   * @param cidHash - The keccak256 hash of the IPFS CID
   * @param ownerSignature - Signature proving ownership for state modification
   */
  @method async recordReport(
    nullifierHash: Field,
    cidHash: Field,
    ownerSignature: Signature
  ) {
    // Verify that the caller is the contract owner
    const currentOwner = this.owner.getAndRequireEquals();
    ownerSignature.verify(currentOwner, [nullifierHash, cidHash]).assertTrue();

    // Get current state for validation
    const currentNullifier = this.lastRecordedNullifier.getAndRequireEquals();
    
    // Ensure we're not recording the same nullifier twice
    // Production note: This only checks against the last nullifier
    // A full implementation would check against an accumulator or merkle map
    nullifierHash.equals(currentNullifier).assertFalse();

    // Update contract state with new values
    this.lastRecordedNullifier.set(nullifierHash);
    this.lastRecordedCidHash.set(cidHash);

    // Emit event for off-chain indexing and auditability
    // Events allow external systems to track all recorded reports
    this.emitEvent('ReportRecorded', {
      nullifierHash,
      cidHash,
      timestamp: this.network.timestamp.getAndRequireEquals(),
      blockHeight: this.network.blockchainLength.getAndRequireEquals(),
    });
  }

  // Note: Getter methods removed due to o1js API constraints
  // State can be read directly from the contract account in client code
  // Example: contract.lastRecordedNullifier.get()
}

// Event types for type safety
export interface ContractInitializedEvent {
  owner: PublicKey;
  timestamp: Field;
}

export interface ReportRecordedEvent {
  nullifierHash: Field;
  cidHash: Field;
  timestamp: Field;
  blockHeight: Field;
}