import * as fs from "node:fs";
import * as path from "node:path";
import hre, { ethers } from "hardhat";
import { IpfsService, verifyCid } from "../ipfs/ipfsService";
import { EventIndexer, loadDeploymentsFile } from "../indexer/eventIndexer";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`E2E Assertion Failed: ${message}`);
  }
}

async function advanceTime(seconds: number): Promise<void> {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

async function main(): Promise<void> {
  const networkName = hre.network.name;
  const deploymentsPath = path.resolve(
    process.cwd(),
    "deployments",
    `${networkName}.json`
  );
  const deployments = loadDeploymentsFile(deploymentsPath);

  const code = await ethers.provider.getCode(deployments.contracts.Crowdfunding.address);
  if (code === "0x") {
    throw new Error(
      `No contract bytecode found at ${deployments.contracts.Crowdfunding.address} on network '${networkName}'. ` +
        `Run 'npm run deploy:local' first.`
    );
  }

  const signers = await ethers.getSigners();
  assert(signers.length >= 4, "Expected at least 4 funded accounts on local network");
  const [admin, creator, backer1, backer2] = signers;

  const creatorRegistry = await ethers.getContractAt(
    "CreatorRegistry",
    deployments.contracts.CreatorRegistry.address
  );
  const rewardToken = await ethers.getContractAt(
    "RewardToken",
    deployments.contracts.RewardToken.address
  );
  const crowdfunding = await ethers.getContractAt(
    "Crowdfunding",
    deployments.contracts.Crowdfunding.address
  );

  const ipfs = new IpfsService({ mode: "local" });
  const rewardRate = await crowdfunding.rewardRate();

  console.log("=== CrowdFund dApp Local E2E Demonstration ===");
  console.log(`Network:  ${deployments.network} (chainId=${deployments.chainId})`);
  console.log(`Admin:    ${admin.address}`);
  console.log(`Creator:  ${creator.address}`);
  console.log(`Backer 1: ${backer1.address}`);
  console.log(`Backer 2: ${backer2.address}`);

  // Step 0: Ensure Creator (Account #1) is registered as an active creator
  let registerCreatorTxHash: string | null = null;
  const creatorProfileUpload = await ipfs.uploadMetadata({
    title: "Solar Campus Engineering Team",
    description: "Student research group building open-source solar microgrid telemetry.",
    category: "CreatorProfile"
  });

  const alreadyActive = await creatorRegistry.isActiveCreator(creator.address);
  if (!alreadyActive) {
    const regTx = await creatorRegistry
      .connect(admin)
      .registerCreator(creator.address, "Solar Campus Team", creatorProfileUpload.cid);
    const regReceipt = await regTx.wait();
    registerCreatorTxHash = regReceipt?.hash ?? regTx.hash;
    console.log(`[Admin] Registered Creator ${creator.address} (tx=${registerCreatorTxHash})`);
  } else {
    console.log(`[Admin] Creator ${creator.address} is already registered and active.`);
  }
  assert(await creatorRegistry.isActiveCreator(creator.address), "Creator must be active");

  // =========================================================================
  // SCENARIO A: Successful Campaign -> Pull Payout -> ERC-20 CFR Reward Claim
  // =========================================================================
  console.log("\n--- Scenario A: Successful Campaign + Payout + CFR Reward ---");
  const metaA = await ipfs.uploadMetadata({
    title: "Open Solar Telemetry Kit",
    description:
      "Hardware and firmware kit for university labs to measure solar microgrid efficiency.",
    category: "CleanTech",
    image: "ipfs://solar-kit-preview"
  });
  assert(metaA.cid.startsWith("bafkrei"), "Scenario A CID must be CIDv1 raw (bafkrei...)");
  assert(verifyCid(metaA.cid, metaA.raw), "Scenario A CID integrity verification failed");
  const fetchedMetaA = await ipfs.fetchMetadata(metaA.cid);
  assert(fetchedMetaA.title === metaA.metadata.title, "Scenario A IPFS round-trip mismatch");
  console.log(`[IPFS] Uploaded Scenario A metadata: cid=${metaA.cid}`);

  const latestBlockA = await ethers.provider.getBlock("latest");
  assert(latestBlockA !== null, "Could not fetch latest block");
  const deadlineA = BigInt(latestBlockA.timestamp) + 3600n;
  const goalA = ethers.parseEther("2.0");

  const createATx = await crowdfunding
    .connect(creator)
    .createCampaign(goalA, deadlineA, metaA.cid);
  const createAReceipt = await createATx.wait();
  assert(createAReceipt !== null, "createCampaign A receipt missing");
  const campaignIdA = await crowdfunding.campaignCount();
  console.log(`[Creator] Created Campaign #${campaignIdA} (goal=2.0 ETH, tx=${createAReceipt.hash})`);

  const contribA1Amount = ethers.parseEther("1.2");
  const contribA2Amount = ethers.parseEther("1.0");
  const totalRaisedA = contribA1Amount + contribA2Amount;

  const contribA1Tx = await crowdfunding
    .connect(backer1)
    .contribute(campaignIdA, { value: contribA1Amount });
  const contribA1Receipt = await contribA1Tx.wait();
  const contribA2Tx = await crowdfunding
    .connect(backer2)
    .contribute(campaignIdA, { value: contribA2Amount });
  const contribA2Receipt = await contribA2Tx.wait();
  console.log(
    `[Backers] Backer1 contributed 1.2 ETH, Backer2 contributed 1.0 ETH (total=2.2 ETH)`
  );

  await advanceTime(3605);

  const finalizeATx = await crowdfunding.connect(backer1).finalizeCampaign(campaignIdA);
  const finalizeAReceipt = await finalizeATx.wait();
  const campaignAAfterFinalize = await crowdfunding.getCampaign(campaignIdA);
  assert(
    Number(campaignAAfterFinalize.state) === 1,
    `Expected Campaign #${campaignIdA} state Successful (1), got ${campaignAAfterFinalize.state}`
  );
  console.log(`[Backer1] Finalized Campaign #${campaignIdA} -> Successful`);

  const creatorBalanceBefore = await ethers.provider.getBalance(creator.address);
  const withdrawATx = await crowdfunding.connect(creator).withdrawFunds(campaignIdA);
  const withdrawAReceipt = await withdrawATx.wait();
  assert(withdrawAReceipt !== null, "withdrawFunds receipt missing");
  const withdrawGasCost = withdrawAReceipt.gasUsed * withdrawAReceipt.gasPrice;
  const creatorBalanceAfter = await ethers.provider.getBalance(creator.address);
  assert(
    creatorBalanceAfter - creatorBalanceBefore + withdrawGasCost === totalRaisedA,
    "Creator payout net ETH delta mismatch"
  );
  const campaignAAfterWithdraw = await crowdfunding.getCampaign(campaignIdA);
  assert(Number(campaignAAfterWithdraw.state) === 3, "Campaign A must transition to PaidOut (3)");
  console.log(`[Creator] Withdrew 2.2 ETH via Pull Payment -> PaidOut`);

  const cfrBefore = await rewardToken.balanceOf(backer1.address);
  const claimRewardTx = await crowdfunding.connect(backer1).claimReward(campaignIdA);
  const claimRewardReceipt = await claimRewardTx.wait();
  const cfrAfter = await rewardToken.balanceOf(backer1.address);
  const expectedReward = contribA1Amount * rewardRate;
  assert(
    cfrAfter - cfrBefore === expectedReward,
    `Expected CFR reward ${expectedReward}, got ${cfrAfter - cfrBefore}`
  );
  assert(
    await crowdfunding.hasClaimedReward(campaignIdA, backer1.address),
    "hasClaimedReward must be true"
  );
  console.log(
    `[Backer1] Claimed ${ethers.formatUnits(expectedReward, 18)} CFR reward tokens`
  );

  // =========================================================================
  // SCENARIO B: Failed Campaign -> Pull Refund + Double-Refund Rejection
  // =========================================================================
  console.log("\n--- Scenario B: Failed Campaign + Pull Refund ---");
  const metaB = await ipfs.uploadMetadata({
    title: "Autonomous Drone Greenhouse Scanner",
    description: "Prototype drone scanner requiring 5 ETH hardware seed funding.",
    category: "Robotics"
  });
  assert(metaB.cid.startsWith("bafkrei"), "Scenario B CID must be CIDv1 raw (bafkrei...)");
  assert(verifyCid(metaB.cid, metaB.raw), "Scenario B CID integrity verification failed");
  console.log(`[IPFS] Uploaded Scenario B metadata: cid=${metaB.cid}`);

  const latestBlockB = await ethers.provider.getBlock("latest");
  assert(latestBlockB !== null, "Could not fetch latest block for Scenario B");
  const deadlineB = BigInt(latestBlockB.timestamp) + 3600n;
  const goalB = ethers.parseEther("5.0");

  const createBTx = await crowdfunding
    .connect(creator)
    .createCampaign(goalB, deadlineB, metaB.cid);
  const createBReceipt = await createBTx.wait();
  const campaignIdB = await crowdfunding.campaignCount();
  console.log(`[Creator] Created Campaign #${campaignIdB} (goal=5.0 ETH)`);

  const contribBAmount = ethers.parseEther("0.75");
  const contribBTx = await crowdfunding
    .connect(backer1)
    .contribute(campaignIdB, { value: contribBAmount });
  const contribBReceipt = await contribBTx.wait();
  console.log(`[Backer1] Contributed 0.75 ETH to Campaign #${campaignIdB}`);

  await advanceTime(3605);

  const finalizeBTx = await crowdfunding.connect(backer1).finalizeCampaign(campaignIdB);
  const finalizeBReceipt = await finalizeBTx.wait();
  const campaignBAfterFinalize = await crowdfunding.getCampaign(campaignIdB);
  assert(
    Number(campaignBAfterFinalize.state) === 2,
    `Expected Campaign #${campaignIdB} state Failed (2), got ${campaignBAfterFinalize.state}`
  );
  console.log(`[Backer1] Finalized Campaign #${campaignIdB} -> Failed`);

  const backer1BalanceBeforeRefund = await ethers.provider.getBalance(backer1.address);
  const refundTx = await crowdfunding.connect(backer1).claimRefund(campaignIdB);
  const refundReceipt = await refundTx.wait();
  assert(refundReceipt !== null, "claimRefund receipt missing");
  const refundGasCost = refundReceipt.gasUsed * refundReceipt.gasPrice;
  const backer1BalanceAfterRefund = await ethers.provider.getBalance(backer1.address);
  assert(
    backer1BalanceAfterRefund - backer1BalanceBeforeRefund + refundGasCost === contribBAmount,
    "Backer1 refund net ETH delta mismatch"
  );
  assert(
    (await crowdfunding.getContribution(campaignIdB, backer1.address)) === 0n,
    "Contribution must be zeroed after refund"
  );
  console.log(`[Backer1] Claimed 0.75 ETH refund via Pull Payment (balance restored)`);

  let doubleRefundRejected = false;
  try {
    await crowdfunding.connect(backer1).claimRefund(campaignIdB);
  } catch {
    doubleRefundRejected = true;
  }
  assert(doubleRefundRejected, "Double refund MUST be rejected");
  console.log(`[Security] Double refund attempt properly rejected`);

  // =========================================================================
  // EVENT INDEXER SYNC & IDEMPOTENCY VERIFICATION
  // =========================================================================
  console.log("\n--- Event Indexer Sync & Deduplication Verification ---");
  const indexer = new EventIndexer({
    provider: ethers.provider,
    deployments,
    stateFilePath: null
  });

  const firstSync = await indexer.syncOnce();
  const secondSync = await indexer.syncOnce(deployments.deployBlock);

  assert(firstSync.totalIndexed > 0, "Indexer should have indexed events");
  assert(
    secondSync.newlyIndexed === 0,
    `Re-sync must produce 0 duplicates, got ${secondSync.newlyIndexed}`
  );
  assert(
    secondSync.totalIndexed === firstSync.totalIndexed,
    "Total indexed count must remain identical after full re-sync"
  );

  const campaignAEvents = indexer.getEvents({ campaignId: campaignIdA.toString() });
  const campaignBEvents = indexer.getEvents({ campaignId: campaignIdB.toString() });
  const mintedEvents = indexer.getEvents({ eventName: "RewardsMinted" });

  assert(campaignAEvents.length >= 6, "Expected >= 6 events for Scenario A campaign");
  assert(campaignBEvents.length >= 4, "Expected >= 4 events for Scenario B campaign");
  assert(mintedEvents.length >= 1, "Expected >= 1 RewardsMinted event");

  console.log(
    `[Indexer] First sync: ${firstSync.totalIndexed} events; Full re-sync newlyIndexed=${secondSync.newlyIndexed} (0 duplicates)`
  );

  const summary = {
    executedAt: new Date().toISOString(),
    network: deployments.network,
    chainId: deployments.chainId,
    contracts: {
      CreatorRegistry: deployments.contracts.CreatorRegistry.address,
      RewardToken: deployments.contracts.RewardToken.address,
      Crowdfunding: deployments.contracts.Crowdfunding.address
    },
    accounts: {
      admin: admin.address,
      creator: creator.address,
      backer1: backer1.address,
      backer2: backer2.address
    },
    scenarioA_SuccessfulCampaign: {
      campaignId: campaignIdA.toString(),
      ipfsCid: metaA.cid,
      ipfsVerified: true,
      goalEth: ethers.formatEther(goalA),
      totalRaisedEth: ethers.formatEther(totalRaisedA),
      finalState: "PaidOut",
      creatorPayoutEth: ethers.formatEther(totalRaisedA),
      backer1RewardCfr: ethers.formatUnits(expectedReward, 18),
      txHashes: {
        registerCreator: registerCreatorTxHash,
        createCampaign: createAReceipt.hash,
        contributeBacker1: contribA1Receipt?.hash ?? contribA1Tx.hash,
        contributeBacker2: contribA2Receipt?.hash ?? contribA2Tx.hash,
        finalizeCampaign: finalizeAReceipt?.hash ?? finalizeATx.hash,
        withdrawFunds: withdrawAReceipt.hash,
        claimReward: claimRewardReceipt?.hash ?? claimRewardTx.hash
      }
    },
    scenarioB_FailedCampaignRefund: {
      campaignId: campaignIdB.toString(),
      ipfsCid: metaB.cid,
      ipfsVerified: true,
      goalEth: ethers.formatEther(goalB),
      totalRaisedEth: ethers.formatEther(contribBAmount),
      finalState: "Failed",
      backer1RefundEth: ethers.formatEther(contribBAmount),
      doubleRefundRejected,
      txHashes: {
        createCampaign: createBReceipt?.hash ?? createBTx.hash,
        contributeBacker1: contribBReceipt?.hash ?? contribBTx.hash,
        finalizeCampaign: finalizeBReceipt?.hash ?? finalizeBTx.hash,
        claimRefund: refundReceipt.hash
      }
    },
    indexerVerification: {
      firstSync,
      resyncFromDeployBlock: secondSync,
      deduplicationPassed: secondSync.newlyIndexed === 0,
      campaignAEventCount: campaignAEvents.length,
      campaignBEventCount: campaignBEvents.length,
      rewardsMintedEventCount: mintedEvents.length
    }
  };

  const outDir = path.resolve(process.cwd(), "evidence", "e2e");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "local-e2e-summary.json");
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), "utf8");

  console.log(`\nE2E summary saved to: ${outPath}`);
  console.log("=== Local E2E Demonstration Passed ===");
}

main().catch((err) => {
  console.error("Local E2E demo failed:", err);
  process.exit(1);
});
