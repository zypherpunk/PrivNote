// Type definitions for the cross-chain anonymous reporting system

export interface ReportData {
  timestamp: string;
  reportType: string;
  content: string;
  metadata: {
    version: string;
    schema: string;
  };
}

export interface MemoData {
  cid: string;
  nullifierHash: string;
  signalHash: string;
  externalNullifier: string;
}

export interface EncryptionKeys {
  publicKey: string;
  privateKey: string;
}

export interface ZcashConfig {
  rpcUser: string;
  rpcPassword: string;
  rpcHost: string;
  rpcPort: number;
  saplingAddress: string;
  viewingKey: string;
}

export interface MinaConfig {
  privateKey: string;
  publicKey: string;
  endpoint: string;
  zkappAddress?: string | undefined;
}

export interface IPFSConfig {
  web3StorageToken: string;
  gatewayUrl?: string;
}

export interface SystemConfig {
  externalNullifier: string;
  networkMode: 'regtest' | 'testnet' | 'mainnet';
  debugMode: boolean;
}