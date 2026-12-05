export interface AgentCard {
  name: string;
  network: 'sepolia';
  endpoint: string;
  context: string;
  /** Unix seconds at which the ENSv2 leaf registration expires, if the registry sets one. */
  expiry?: number;
}
