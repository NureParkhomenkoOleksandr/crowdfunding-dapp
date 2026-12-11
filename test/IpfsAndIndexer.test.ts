import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  computeCidV1,
  verifyCid,
  IpfsService,
  IpfsIntegrityError,
  IpfsNotFoundError,
  IpfsValidationError
} from "../ipfs/ipfsService";
import { EventIndexer, DeploymentsConfig } from "../indexer/eventIndexer";

describe("Additional Tasks: IPFS Metadata & Event Indexer", function () {
  let tmpDir: string;

  beforeEach(function () {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crowdfund-test-"));
  });

  afterEach(function () {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("IPFS CIDv1 Metadata Service (Additional Task #1)", function () {
    it("computes exact spec-compliant IPFS CIDv1 (raw codec + SHA-256) matching IPFS test vector", function () {
      // Official IPFS CIDv1 raw+sha2-256 test vector for empty content ""
      const emptyCid = computeCidV1(Buffer.alloc(0));
      expect(emptyCid).to.equal("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku");
      expect(verifyCid(emptyCid, "")).to.equal(true);
      expect(verifyCid(emptyCid, "tampered")).to.equal(false);
    });

    it("uploads canonical metadata to local content-addressed store and fetches it back by CID", async function () {
      const storeDir = path.join(tmpDir, "ipfs-store");
      const ipfs = new IpfsService({
        mode: "local",
        storeDir,
        gatewayUrl: "http://127.0.0.1:4000/ipfs",
        apiUrl: "http://127.0.0.1:5001",
        pinataJwt: ""
      });

      const uploaded = await ipfs.uploadMetadata({
        title: "Open Solar Microgrid",
        description: "Community solar microgrid funded via CrowdFund dApp",
        category: "Clean Energy",
        createdAt: "2026-12-11T18:00:00.000Z"
      });

      expect(uploaded.cid).to.match(/^bafkrei[a-z2-7]{52}$/);
      expect(uploaded.mode).to.equal("local");

      const fetched = await ipfs.fetchMetadata(uploaded.cid);
      expect(fetched.title).to.equal("Open Solar Microgrid");
      expect(fetched.category).to.equal("Clean Energy");
      expect(fetched.schemaVersion).to.equal("1.0.0");
    });

    it("detects corrupted IPFS content (IpfsIntegrityError) and rejects missing/invalid metadata", async function () {
      const storeDir = path.join(tmpDir, "ipfs-store");
      const ipfs = new IpfsService({
        mode: "local",
        storeDir,
        gatewayUrl: "http://127.0.0.1:4000/ipfs",
        apiUrl: "http://127.0.0.1:5001",
        pinataJwt: ""
      });

      const uploaded = await ipfs.uploadMetadata({
        title: "Integrity Test",
        description: "Verifying tamper detection",
        category: "Security",
        createdAt: "2026-12-11T18:00:00.000Z"
      });

      // Tamper with stored JSON on disk
      const storedPath = path.join(storeDir, `${uploaded.cid}.json`);
      fs.writeFileSync(storedPath, '{"title":"TAMPERED"}', "utf8");

      let integrityFailed = false;
      try {
        await ipfs.fetchMetadata(uploaded.cid);
      } catch (err) {
        integrityFailed = err instanceof IpfsIntegrityError;
      }
      expect(integrityFailed).to.equal(true);

      let missingFailed = false;
      try {
        await ipfs.fetchMetadata("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku");
      } catch (err) {
        missingFailed = err instanceof IpfsNotFoundError;
      }
      expect(missingFailed).to.equal(true);

      let validationFailed = false;
      try {
        await ipfs.uploadMetadata({ title: "   ", description: "desc", category: "cat" });
      } catch (err) {
        validationFailed = err instanceof IpfsValidationError;
      }
      expect(validationFailed).to.equal(true);
    });
  });

  describe("Minimal Event Indexer (Additional Task #2)", function () {
    it("indexes historical + live events across all 3 contracts, deduplicates re-syncs, filters, and restores checkpoint", async function () {
      const [admin, creator, backer] = await ethers.getSigners();
      const startBlock = await ethers.provider.getBlockNumber();

      const CreatorRegistry = await ethers.getContractFactory("CreatorRegistry");
      const registry = await CreatorRegistry.deploy(admin.address);
      await registry.waitForDeployment();

      const RewardToken = await ethers.getContractFactory("RewardToken");
      const token = await RewardToken.deploy("CrowdFund Reward", "CFR", admin.address);
      await token.waitForDeployment();

      const Crowdfunding = await ethers.getContractFactory("Crowdfunding");
      const crowdfunding = await Crowdfunding.deploy(
        await registry.getAddress(),
        await token.getAddress(),
        100n,
        admin.address
      );
      await crowdfunding.waitForDeployment();

      await token.connect(admin).grantRole(await token.MINTER_ROLE(), await crowdfunding.getAddress());

      const cid = computeCidV1(JSON.stringify({ title: "Indexer Campaign" }));
      await registry.connect(admin).registerCreator(creator.address, "Alice Creator", cid);

      const deadline = BigInt(await time.latest()) + 3600n;
      await crowdfunding.connect(creator).createCampaign(ethers.parseEther("1"), deadline, cid);
      await crowdfunding.connect(backer).contribute(1n, { value: ethers.parseEther("1") });

      const deployments: DeploymentsConfig = {
        network: "hardhat",
        chainId: 31337,
        deployedAt: new Date().toISOString(),
        deployBlock: startBlock,
        rewardRate: "100",
        contracts: {
          CreatorRegistry: {
            address: await registry.getAddress(),
            abi: JSON.parse(registry.interface.formatJson())
          },
          RewardToken: {
            address: await token.getAddress(),
            abi: JSON.parse(token.interface.formatJson())
          },
          Crowdfunding: {
            address: await crowdfunding.getAddress(),
            abi: JSON.parse(crowdfunding.interface.formatJson())
          }
        }
      };

      const checkpointPath = path.join(tmpDir, "indexer-state.json");
      const indexer = new EventIndexer({
        provider: ethers.provider,
        deployments,
        stateFilePath: checkpointPath
      });

      // 1. Historical backfill
      const firstSync = await indexer.syncOnce();
      expect(firstSync.newlyIndexed).to.equal(3); // CreatorRegistered, CampaignCreated, ContributionReceived
      expect(firstSync.totalIndexed).to.equal(3);

      // 2. Idempotent re-sync from startBlock MUST add 0 duplicates
      const duplicateCheck = await indexer.syncOnce(startBlock);
      expect(duplicateCheck.newlyIndexed).to.equal(0);
      expect(duplicateCheck.totalIndexed).to.equal(3);

      // 3. New live events after initial sync
      await time.increaseTo(deadline);
      await crowdfunding.connect(backer).finalizeCampaign(1n);
      await crowdfunding.connect(creator).withdrawFunds(1n);
      await crowdfunding.connect(backer).claimReward(1n);

      const liveSync = await indexer.syncOnce();
      expect(liveSync.newlyIndexed).to.equal(4); // CampaignFinalized, FundsWithdrawn, RewardsMinted, RewardClaimed
      expect(liveSync.totalIndexed).to.equal(7);

      // 4. Filtering by campaignId, eventName, actor (ContributionReceived, RewardsMinted, RewardClaimed)
      expect(indexer.getEvents({ campaignId: "1" }).length).to.equal(5);
      expect(indexer.getEvents({ eventName: "RewardsMinted" }).length).to.equal(1);
      expect(indexer.getEvents({ actor: backer.address }).length).to.equal(3);

      // 5. Persistence across restarts without duplicates
      const restartedIndexer = new EventIndexer({
        provider: ethers.provider,
        deployments,
        stateFilePath: checkpointPath
      });
      expect(restartedIndexer.getEvents().length).to.equal(7);
      const resyncAfterRestart = await restartedIndexer.syncOnce(startBlock);
      expect(resyncAfterRestart.newlyIndexed).to.equal(0);
      expect(resyncAfterRestart.totalIndexed).to.equal(7);
    });
  });
});
