import * as fs from "node:fs";
import * as path from "node:path";
import { Interface, InterfaceAbi, JsonRpcProvider, Log, Provider } from "ethers";

export type IndexedContractName = "Crowdfunding" | "CreatorRegistry" | "RewardToken";

export interface ContractDeploymentInfo {
  address: string;
  abi: InterfaceAbi;
}

export interface DeploymentsConfig {
  network: string;
  chainId: number;
  deployedAt: string;
  deployBlock: number;
  rewardTokenName?: string;
  rewardTokenSymbol?: string;
  rewardRate?: string;
  deployer?: string;
  contracts: {
    CreatorRegistry: ContractDeploymentInfo;
    RewardToken: ContractDeploymentInfo;
    Crowdfunding: ContractDeploymentInfo;
  };
}

export interface IndexedEvent {
  id: string;
  contractName: IndexedContractName;
  contractAddress: string;
  eventName: string;
  blockNumber: number;
  blockTimestamp: number;
  transactionHash: string;
  logIndex: number;
  campaignId: string | null;
  actor: string | null;
  args: Record<string, string | number | boolean>;
}

export interface EventFilter {
  campaignId?: string;
  eventName?: string;
  actor?: string;
  contractName?: string;
  limit?: number;
}

export interface SyncResult {
  fromBlock: number;
  toBlock: number;
  newlyIndexed: number;
  totalIndexed: number;
  lastSyncedBlock: number;
}

export interface IndexerOptions {
  provider: Provider;
  deployments: DeploymentsConfig;
  stateFilePath?: string | null;
  chunkSize?: number;
}

interface PersistedIndexerState {
  version: 1;
  network: string;
  chainId: number;
  crowdfundingAddress: string;
  creatorRegistryAddress: string;
  rewardTokenAddress: string;
  lastSyncedBlock: number;
  updatedAt: string;
  events: IndexedEvent[];
}

const TRACKED_EVENTS: Record<IndexedContractName, readonly string[]> = {
  Crowdfunding: [
    "CampaignCreated",
    "ContributionReceived",
    "CampaignFinalized",
    "FundsWithdrawn",
    "RefundClaimed",
    "RewardClaimed",
    "Paused",
    "Unpaused"
  ],
  CreatorRegistry: [
    "CreatorRegistered",
    "CreatorStatusUpdated",
    "CreatorMetadataUpdated"
  ],
  RewardToken: ["RewardsMinted"]
};

const CAMPAIGN_STATE_LABELS = ["Active", "Successful", "Failed", "PaidOut"] as const;

interface TrackedContractTarget {
  name: IndexedContractName;
  address: string;
  iface: Interface;
  trackedEventSet: Set<string>;
  topic0List: string[];
}

function normalizeArgValue(value: unknown): string | number | boolean {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  return String(value);
}

function extractActor(args: Record<string, string | number | boolean>): string | null {
  const candidates = ["creator", "backer", "to", "account"];
  for (const key of candidates) {
    const val = args[key];
    if (typeof val === "string" && val.startsWith("0x") && val.length === 42) {
      return val;
    }
  }
  return null;
}

export function loadDeploymentsFile(filePath: string): DeploymentsConfig {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Deployments file not found: ${resolved}`);
  }
  const raw = fs.readFileSync(resolved, "utf8");
  const parsed = JSON.parse(raw) as DeploymentsConfig;
  if (
    !parsed ||
    !parsed.contracts?.CreatorRegistry?.address ||
    !parsed.contracts?.RewardToken?.address ||
    !parsed.contracts?.Crowdfunding?.address
  ) {
    throw new Error(`Invalid deployments file format: ${resolved}`);
  }
  return parsed;
}

export class EventIndexer {
  private readonly provider: Provider;
  private readonly deployments: DeploymentsConfig;
  private readonly stateFilePath: string | null;
  private readonly chunkSize: number;
  private readonly targets: TrackedContractTarget[];
  private readonly eventsById: Map<string, IndexedEvent> = new Map();
  private readonly blockTimestampCache: Map<number, number> = new Map();

  private lastSyncedBlock: number;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private syncInFlight: Promise<SyncResult> | null = null;

  constructor(options: IndexerOptions) {
    this.provider = options.provider;
    this.deployments = options.deployments;
    this.stateFilePath =
      options.stateFilePath === undefined
        ? path.resolve(process.cwd(), ".indexer-state.json")
        : options.stateFilePath;
    this.chunkSize = Math.max(1, options.chunkSize ?? 2000);
    this.lastSyncedBlock = Math.max(0, options.deployments.deployBlock ?? 0) - 1;

    this.targets = (["Crowdfunding", "CreatorRegistry", "RewardToken"] as const).map((name) => {
      const info = options.deployments.contracts[name];
      const iface = new Interface(info.abi);
      const trackedEventNames = TRACKED_EVENTS[name];
      const topic0List: string[] = [];
      for (const eventName of trackedEventNames) {
        const fragment = iface.getEvent(eventName);
        if (fragment) {
          topic0List.push(fragment.topicHash);
        }
      }
      return {
        name,
        address: info.address,
        iface,
        trackedEventSet: new Set(trackedEventNames),
        topic0List
      };
    });

    this.loadCheckpoint();
  }

  public static fromDeploymentsFile(
    deploymentsFilePath: string,
    rpcUrl: string,
    options?: { stateFilePath?: string | null; chunkSize?: number }
  ): EventIndexer {
    const deployments = loadDeploymentsFile(deploymentsFilePath);
    const provider = new JsonRpcProvider(rpcUrl);
    return new EventIndexer({
      provider,
      deployments,
      stateFilePath: options?.stateFilePath,
      chunkSize: options?.chunkSize
    });
  }

  public getStatus(): {
    network: string;
    chainId: number;
    deployBlock: number;
    lastSyncedBlock: number;
    indexedEventsCount: number;
    polling: boolean;
  } {
    return {
      network: this.deployments.network,
      chainId: this.deployments.chainId,
      deployBlock: this.deployments.deployBlock ?? 0,
      lastSyncedBlock: Math.max(0, this.lastSyncedBlock),
      indexedEventsCount: this.eventsById.size,
      polling: this.pollTimer !== null
    };
  }

  public async syncOnce(fromBlockOverride?: number): Promise<SyncResult> {
    if (this.syncInFlight) {
      const current = await this.syncInFlight;
      if (fromBlockOverride === undefined) {
        return current;
      }
    }

    const promise = this.performSync(fromBlockOverride);
    this.syncInFlight = promise;
    try {
      return await promise;
    } finally {
      if (this.syncInFlight === promise) {
        this.syncInFlight = null;
      }
    }
  }

  private async performSync(fromBlockOverride?: number): Promise<SyncResult> {
    const latestBlock = await this.provider.getBlockNumber();

    // Detect local chain reset (e.g., restarted Hardhat node with lower block height)
    if (this.lastSyncedBlock > latestBlock) {
      this.eventsById.clear();
      this.blockTimestampCache.clear();
      this.lastSyncedBlock = Math.max(0, this.deployments.deployBlock ?? 0) - 1;
    }

    const defaultStart =
      this.lastSyncedBlock < 0
        ? Math.max(0, this.deployments.deployBlock ?? 0)
        : this.lastSyncedBlock + 1;

    const startBlock =
      fromBlockOverride !== undefined ? Math.max(0, fromBlockOverride) : defaultStart;

    if (startBlock > latestBlock) {
      return {
        fromBlock: startBlock,
        toBlock: latestBlock,
        newlyIndexed: 0,
        totalIndexed: this.eventsById.size,
        lastSyncedBlock: Math.max(0, this.lastSyncedBlock)
      };
    }

    let newlyIndexed = 0;

    for (let chunkFrom = startBlock; chunkFrom <= latestBlock; chunkFrom += this.chunkSize) {
      const chunkTo = Math.min(chunkFrom + this.chunkSize - 1, latestBlock);

      for (const target of this.targets) {
        if (target.topic0List.length === 0) {
          continue;
        }

        const logs = await this.provider.getLogs({
          address: target.address,
          fromBlock: chunkFrom,
          toBlock: chunkTo,
          topics: [target.topic0List]
        });

        for (const log of logs) {
          const added = await this.processLog(target, log);
          if (added) {
            newlyIndexed += 1;
          }
        }
      }
    }

    this.lastSyncedBlock = Math.max(this.lastSyncedBlock, latestBlock);
    this.saveCheckpoint();

    return {
      fromBlock: startBlock,
      toBlock: latestBlock,
      newlyIndexed,
      totalIndexed: this.eventsById.size,
      lastSyncedBlock: this.lastSyncedBlock
    };
  }

  private async processLog(target: TrackedContractTarget, log: Log): Promise<boolean> {
    const dedupId = `${log.transactionHash.toLowerCase()}:${log.index}`;
    if (this.eventsById.has(dedupId)) {
      return false;
    }

    let parsed;
    try {
      parsed = target.iface.parseLog({
        topics: [...log.topics],
        data: log.data
      });
    } catch {
      return false;
    }

    if (!parsed || !target.trackedEventSet.has(parsed.name)) {
      return false;
    }

    const args: Record<string, string | number | boolean> = {};
    parsed.fragment.inputs.forEach((input, idx) => {
      const key = input.name || `arg${idx}`;
      args[key] = normalizeArgValue(parsed.args[idx]);
    });

    if (parsed.name === "CampaignFinalized" && args.newState !== undefined) {
      const stateIdx = Number(args.newState);
      args.newState = stateIdx;
      args.newStateLabel = CAMPAIGN_STATE_LABELS[stateIdx] ?? String(stateIdx);
    }

    const blockTimestamp = await this.getBlockTimestamp(log.blockNumber);
    const campaignId = args.campaignId !== undefined ? String(args.campaignId) : null;
    const actor = extractActor(args);

    const indexed: IndexedEvent = {
      id: dedupId,
      contractName: target.name,
      contractAddress: target.address,
      eventName: parsed.name,
      blockNumber: log.blockNumber,
      blockTimestamp,
      transactionHash: log.transactionHash,
      logIndex: log.index,
      campaignId,
      actor,
      args
    };

    this.eventsById.set(dedupId, indexed);
    return true;
  }

  private async getBlockTimestamp(blockNumber: number): Promise<number> {
    const cached = this.blockTimestampCache.get(blockNumber);
    if (cached !== undefined) {
      return cached;
    }
    const block = await this.provider.getBlock(blockNumber);
    const ts = block ? Number(block.timestamp) : 0;
    this.blockTimestampCache.set(blockNumber, ts);
    return ts;
  }

  public getEvents(filter?: EventFilter): IndexedEvent[] {
    const campaignIdFilter = filter?.campaignId?.trim() || "";
    const eventNameFilter = filter?.eventName?.trim().toLowerCase() || "";
    const actorFilter = filter?.actor?.trim().toLowerCase() || "";
    const contractNameFilter = filter?.contractName?.trim().toLowerCase() || "";

    const matched: IndexedEvent[] = [];
    for (const ev of this.eventsById.values()) {
      if (campaignIdFilter && ev.campaignId !== campaignIdFilter) {
        continue;
      }
      if (eventNameFilter && ev.eventName.toLowerCase() !== eventNameFilter) {
        continue;
      }
      if (contractNameFilter && ev.contractName.toLowerCase() !== contractNameFilter) {
        continue;
      }
      if (actorFilter && (!ev.actor || ev.actor.toLowerCase() !== actorFilter)) {
        continue;
      }
      matched.push(ev);
    }

    matched.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);

    if (filter?.limit !== undefined && Number.isFinite(filter.limit) && filter.limit > 0) {
      return matched.slice(0, Math.floor(filter.limit));
    }

    return matched;
  }

  public startPolling(intervalMs = 2000, onError?: (err: unknown) => void): void {
    if (this.pollTimer !== null) {
      return;
    }
    const safeInterval = Math.max(250, intervalMs);
    this.pollTimer = setInterval(() => {
      this.syncOnce().catch((err) => {
        if (onError) {
          onError(err);
        }
      });
    }, safeInterval);
  }

  public stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private loadCheckpoint(): void {
    if (!this.stateFilePath || !fs.existsSync(this.stateFilePath)) {
      return;
    }

    try {
      const raw = fs.readFileSync(this.stateFilePath, "utf8");
      const parsed = JSON.parse(raw) as PersistedIndexerState;
      const sameDeployment =
        parsed.version === 1 &&
        parsed.chainId === this.deployments.chainId &&
        parsed.crowdfundingAddress?.toLowerCase() ===
          this.deployments.contracts.Crowdfunding.address.toLowerCase() &&
        parsed.creatorRegistryAddress?.toLowerCase() ===
          this.deployments.contracts.CreatorRegistry.address.toLowerCase() &&
        parsed.rewardTokenAddress?.toLowerCase() ===
          this.deployments.contracts.RewardToken.address.toLowerCase();

      if (!sameDeployment) {
        return;
      }

      this.lastSyncedBlock =
        typeof parsed.lastSyncedBlock === "number"
          ? parsed.lastSyncedBlock
          : Math.max(0, this.deployments.deployBlock ?? 0) - 1;

      if (Array.isArray(parsed.events)) {
        for (const ev of parsed.events) {
          if (ev && typeof ev.id === "string") {
            this.eventsById.set(ev.id, ev);
          }
        }
      }
    } catch {
      // Ignore corrupt checkpoint and rebuild cleanly from chain
    }
  }

  private saveCheckpoint(): void {
    if (!this.stateFilePath) {
      return;
    }

    const payload: PersistedIndexerState = {
      version: 1,
      network: this.deployments.network,
      chainId: this.deployments.chainId,
      crowdfundingAddress: this.deployments.contracts.Crowdfunding.address,
      creatorRegistryAddress: this.deployments.contracts.CreatorRegistry.address,
      rewardTokenAddress: this.deployments.contracts.RewardToken.address,
      lastSyncedBlock: Math.max(0, this.lastSyncedBlock),
      updatedAt: new Date().toISOString(),
      events: this.getEvents()
    };

    const dir = path.dirname(this.stateFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = JSON.stringify(payload, null, 2);
    const tmpPath = `${this.stateFilePath}.tmp`;

    try {
      fs.writeFileSync(tmpPath, serialized, "utf8");
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch {
      fs.writeFileSync(this.stateFilePath, serialized, "utf8");
      if (fs.existsSync(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
      }
    }
  }
}
