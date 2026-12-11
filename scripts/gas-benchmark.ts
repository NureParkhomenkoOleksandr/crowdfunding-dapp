import * as fs from "node:fs";
import * as path from "node:path";
import { ethers } from "hardhat";
import { computeCidV1 } from "../ipfs/ipfsService";

interface VariantGasMetrics {
  contractName: string;
  deploy: number;
  createCampaignFirst: number;
  createCampaignSecond: number;
  contributeFirst: number;
  contributeRepeat: number;
  finalizeCampaign: number;
  withdrawFunds: number;
  claimReward: number;
  claimRefund: number;
  getCampaignsPage5Estimate: number;
}

interface MetricDefinition {
  key: keyof Omit<VariantGasMetrics, "contractName">;
  label: string;
}

const METRIC_DEFINITIONS: MetricDefinition[] = [
  { key: "deploy", label: "Deployment (`Crowdfunding`)" },
  { key: "createCampaignFirst", label: "`createCampaign` (1st campaign)" },
  { key: "createCampaignSecond", label: "`createCampaign` (2nd campaign)" },
  { key: "contributeFirst", label: "`contribute` (1st contribution)" },
  { key: "contributeRepeat", label: "`contribute` (repeat backer)" },
  { key: "finalizeCampaign", label: "`finalizeCampaign`" },
  { key: "withdrawFunds", label: "`withdrawFunds`" },
  { key: "claimReward", label: "`claimReward`" },
  { key: "claimRefund", label: "`claimRefund`" },
  { key: "getCampaignsPage5Estimate", label: "`getCampaigns(0, 5)` (view gas estimate)" }
];

async function advanceTime(seconds: number): Promise<void> {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

async function measureVariant(
  contractName: "CrowdfundingBaseline" | "CrowdfundingOpt1" | "Crowdfunding"
): Promise<VariantGasMetrics> {
  const [admin, creator, backer1, backer2] = await ethers.getSigners();
  const rewardRate = 100n;

  const CreatorRegistryFactory = await ethers.getContractFactory("CreatorRegistry");
  const registry = await CreatorRegistryFactory.deploy(admin.address);
  await registry.waitForDeployment();

  const RewardTokenFactory = await ethers.getContractFactory("RewardToken");
  const token = await RewardTokenFactory.deploy("CrowdFund Reward", "CFR", admin.address);
  await token.waitForDeployment();

  const TargetFactory = await ethers.getContractFactory(contractName);
  const deployed = await TargetFactory.deploy(
    await registry.getAddress(),
    await token.getAddress(),
    rewardRate,
    admin.address
  );
  const deployTx = deployed.deploymentTransaction();
  const deployReceipt = deployTx ? await deployTx.wait() : null;
  await deployed.waitForDeployment();
  const targetAddress = await deployed.getAddress();
  const deployGas = Number(deployReceipt?.gasUsed ?? 0n);

  const target = await ethers.getContractAt("ICrowdfunding", targetAddress);

  const minterRole = await token.MINTER_ROLE();
  await (await token.connect(admin).grantRole(minterRole, targetAddress)).wait();

  const creatorCid = computeCidV1(JSON.stringify({ name: "Benchmark Creator", version: 1 }));
  await (
    await registry.connect(admin).registerCreator(creator.address, "Benchmark Creator", creatorCid)
  ).wait();

  const latestBlock = await ethers.provider.getBlock("latest");
  const now = BigInt(latestBlock?.timestamp ?? Math.floor(Date.now() / 1000));
  const deadline = now + 3600n;

  // 1. createCampaign (1st campaign — cold _campaignCount)
  const cid1 = computeCidV1(JSON.stringify({ id: 1, title: "Benchmark Campaign 1" }));
  const create1Receipt = await (
    await target.connect(creator).createCampaign(ethers.parseEther("2.0"), deadline, cid1)
  ).wait();
  const createCampaignFirst = Number(create1Receipt!.gasUsed);

  // 2. createCampaign (2nd campaign — warm _campaignCount, used for failed/refund flow)
  const cid2 = computeCidV1(JSON.stringify({ id: 2, title: "Benchmark Campaign 2" }));
  const create2Receipt = await (
    await target.connect(creator).createCampaign(ethers.parseEther("5.0"), deadline, cid2)
  ).wait();
  const createCampaignSecond = Number(create2Receipt!.gasUsed);

  // 3. contribute (1st contribution to Campaign #1)
  const contrib1Receipt = await (
    await target.connect(backer1).contribute(1, { value: ethers.parseEther("1.5") })
  ).wait();
  const contributeFirst = Number(contrib1Receipt!.gasUsed);

  // 4. contribute (repeat contribution from same backer to Campaign #1, reaching goal)
  const contribRepeatReceipt = await (
    await target.connect(backer1).contribute(1, { value: ethers.parseEther("0.5") })
  ).wait();
  const contributeRepeat = Number(contribRepeatReceipt!.gasUsed);

  // Contribution to Campaign #2 (below goal -> will fail)
  await (await target.connect(backer2).contribute(2, { value: ethers.parseEther("1.0") })).wait();

  // Create 3 more campaigns (total 5) to benchmark getCampaigns(0, 5)
  for (let i = 3; i <= 5; i += 1) {
    const cid = computeCidV1(JSON.stringify({ id: i, title: `Benchmark Campaign ${i}` }));
    await (
      await target.connect(creator).createCampaign(ethers.parseEther("1.0"), deadline, cid)
    ).wait();
  }

  // Advance past deadline
  await advanceTime(3605);

  // 5. finalizeCampaign (Campaign #1 -> Successful)
  const finalize1Receipt = await (await target.connect(backer1).finalizeCampaign(1)).wait();
  const finalizeCampaign = Number(finalize1Receipt!.gasUsed);

  // Finalize Campaign #2 -> Failed
  await (await target.connect(backer2).finalizeCampaign(2)).wait();

  // 6. withdrawFunds (Campaign #1)
  const withdrawReceipt = await (await target.connect(creator).withdrawFunds(1)).wait();
  const withdrawFunds = Number(withdrawReceipt!.gasUsed);

  // 7. claimReward (Campaign #1)
  const claimRewardReceipt = await (await target.connect(backer1).claimReward(1)).wait();
  const claimReward = Number(claimRewardReceipt!.gasUsed);

  // 8. claimRefund (Campaign #2)
  const claimRefundReceipt = await (await target.connect(backer2).claimRefund(2)).wait();
  const claimRefund = Number(claimRefundReceipt!.gasUsed);

  // 9. getCampaigns(0, 5) view gas estimate
  const getCampaignsEstimate = await target.getCampaigns.estimateGas(0, 5);
  const getCampaignsPage5Estimate = Number(getCampaignsEstimate);

  return {
    contractName,
    deploy: deployGas,
    createCampaignFirst,
    createCampaignSecond,
    contributeFirst,
    contributeRepeat,
    finalizeCampaign,
    withdrawFunds,
    claimReward,
    claimRefund,
    getCampaignsPage5Estimate
  };
}

function formatDelta(after: number, before: number): string {
  const diff = after - before;
  const pct = before === 0 ? 0 : (diff / before) * 100;
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff} (${sign}${pct.toFixed(2)}%)`;
}

async function main(): Promise<void> {
  console.log("=== CrowdFund dApp Reproducible Gas Optimization Benchmark ===");
  console.log("Running identical scenarios on CrowdfundingBaseline, CrowdfundingOpt1, and Crowdfunding...\n");

  const baseline = await measureVariant("CrowdfundingBaseline");
  const opt1 = await measureVariant("CrowdfundingOpt1");
  const finalOpt = await measureVariant("Crowdfunding");

  const rows = METRIC_DEFINITIONS.map((def) => {
    const bVal = baseline[def.key];
    const o1Val = opt1[def.key];
    const fVal = finalOpt[def.key];

    return {
      metric: def.key,
      label: def.label,
      baseline: bVal,
      opt1: o1Val,
      final: fVal,
      opt1Delta: o1Val - bVal,
      opt1DeltaPct: Number((((o1Val - bVal) / bVal) * 100).toFixed(2)),
      finalVsOpt1Delta: fVal - o1Val,
      finalVsOpt1DeltaPct: Number((((fVal - o1Val) / o1Val) * 100).toFixed(2)),
      totalDelta: fVal - bVal,
      totalDeltaPct: Number((((fVal - bVal) / bVal) * 100).toFixed(2))
    };
  });

  const mdLines: string[] = [
    "# Gas Optimization Benchmark (Before vs After)",
    "",
    `- **Compiler:** Solidity 0.8.24 (optimizer enabled, \`runs = 200\`, \`evmVersion = "shanghai"\`)`,
    `- **Variants:**`,
    `  1. **Baseline (\`CrowdfundingBaseline\`):** Unpacked \`Campaign\` struct (6 fixed storage slots + string), \`string memory\`, repeated storage reads, checked counters.`,
    `  2. **Opt 1 (\`CrowdfundingOpt1\`):** Storage struct packing (2 fixed storage slots + string: \`address + uint64 + uint8\` in slot 0; \`uint96 + uint96 + uint32\` in slot 1; \`mapping => uint96\`).`,
    `  3. **Opt 1 + Opt 2 (\`Crowdfunding\` — Production):** Struct packing + \`string calldata\` + storage pointer & field caching in memory + \`unchecked\` safe arithmetic.`,
    "",
    "| Operation | Baseline (gas) | Opt 1: Packing (gas) | Opt 1 vs Baseline | Final: Opt1+Opt2 (gas) | Opt 2 vs Opt 1 | Total Savings vs Baseline |",
    "|---|---:|---:|---:|---:|---:|---:|"
  ];

  for (const row of rows) {
    mdLines.push(
      `| ${row.label} | ${row.baseline.toLocaleString("en-US")} | ${row.opt1.toLocaleString("en-US")} | ${formatDelta(row.opt1, row.baseline)} | ${row.final.toLocaleString("en-US")} | ${formatDelta(row.final, row.opt1)} | ${formatDelta(row.final, row.baseline)} |`
    );
  }

  const markdown = `${mdLines.join("\n")}\n`;
  console.log(markdown);

  const outDir = path.resolve(process.cwd(), "evidence", "gas");
  fs.mkdirSync(outDir, { recursive: true });

  const jsonPath = path.join(outDir, "gas-optimization-comparison.json");
  const mdPath = path.join(outDir, "gas-optimization-comparison.md");

  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        compiler: { version: "0.8.24", evmVersion: "shanghai", optimizer: { enabled: true, runs: 200 } },
        variants: { baseline, opt1, final: finalOpt },
        comparison: rows
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(mdPath, markdown, "utf8");

  console.log(`Saved benchmark results:`);
  console.log(`  - ${jsonPath}`);
  console.log(`  - ${mdPath}`);
}

main().catch((err) => {
  console.error("Gas benchmark failed:", err);
  process.exit(1);
});
