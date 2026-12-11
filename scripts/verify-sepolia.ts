import * as fs from "node:fs";
import * as path from "node:path";
import hre, { ethers } from "hardhat";
import * as dotenv from "dotenv";

dotenv.config();

const SEPOLIA_CHAIN_ID = 11155111;
const ETHERSCAN_BASE_URL = "https://sepolia.etherscan.io";

type ContractKey = "CreatorRegistry" | "RewardToken" | "Crowdfunding";
type VerificationStatus = "verified" | "already_verified" | "failed";

interface DeploymentContractEntry {
  address: string;
  abi?: unknown[];
}

interface SepoliaDeploymentFile {
  network: string;
  chainId: number;
  deployedAt: string;
  deployBlock: number;
  deployer: string;
  rewardTokenName: string;
  rewardTokenSymbol: string;
  rewardRate: string;
  txHashes?: {
    CreatorRegistry?: string;
    RewardToken?: string;
    Crowdfunding?: string;
    grantMinterRole?: string;
  };
  constructorArgs?: {
    CreatorRegistry?: unknown[];
    RewardToken?: unknown[];
    Crowdfunding?: unknown[];
  };
  contracts: {
    CreatorRegistry: DeploymentContractEntry;
    RewardToken: DeploymentContractEntry;
    Crowdfunding: DeploymentContractEntry;
  };
}

interface ContractVerificationRecord {
  name: ContractKey;
  address: string;
  constructorArgs: unknown[];
  deployTxHash: string | null;
  deployTxUrl: string | null;
  etherscanCodeUrl: string;
  status: VerificationStatus;
  verified: boolean;
  message: string;
}

interface VerificationReport {
  verifiedAt: string;
  network: string;
  chainId: number;
  deployBlock: number;
  deployer: string;
  grantMinterRoleTxHash: string | null;
  grantMinterRoleTxUrl: string | null;
  allVerified: boolean;
  contracts: Record<ContractKey, ContractVerificationRecord>;
}

function buildMarkdownReport(report: VerificationReport): string {
  const lines: string[] = [
    "# Верифікація смарт-контрактів у мережі Sepolia (Etherscan V2)",
    "",
    `- **Дата перевірки:** ${report.verifiedAt}`,
    `- **Мережа:** ${report.network} (\`chainId = ${report.chainId}\`)`,
    `- **Блок розгортання:** ${report.deployBlock}`,
    `- **Адреса деплоєра:** \`${report.deployer}\``,
    `- **Загальний статус:** ${report.allVerified ? "Усі 3 контракти верифіковано" : "Є непідтверджені контракти (див. таблицю)"}`
  ];

  if (report.grantMinterRoleTxHash && report.grantMinterRoleTxUrl) {
    lines.push(
      `- **Транзакція надання \`MINTER_ROLE\`:** [\`${report.grantMinterRoleTxHash}\`](${report.grantMinterRoleTxUrl})`
    );
  }

  lines.push(
    "",
    "| Контракт | Адреса | Статус | Код на Etherscan | Транзакція деплою |",
    "|---|---|---|---|---|"
  );

  const orderedNames: ContractKey[] = ["CreatorRegistry", "RewardToken", "Crowdfunding"];
  for (const name of orderedNames) {
    const rec = report.contracts[name];
    const statusLabel =
      rec.status === "verified"
        ? "Verified"
        : rec.status === "already_verified"
          ? "Already Verified"
          : `Failed (${rec.message.replace(/\|/g, "/")})`;
    const txCell =
      rec.deployTxHash && rec.deployTxUrl
        ? `[\`${rec.deployTxHash.slice(0, 12)}...\`](${rec.deployTxUrl})`
        : "—";
    lines.push(
      `| **${rec.name}** | \`${rec.address}\` | ${statusLabel} | [Переглянути код](${rec.etherscanCodeUrl}) | ${txCell} |`
    );
  }

  lines.push(
    "",
    "## Посилання Etherscan (`#code`)",
    ""
  );
  for (const name of orderedNames) {
    const rec = report.contracts[name];
    lines.push(`- **${rec.name}:** ${rec.etherscanCodeUrl}`);
  }
  lines.push("");

  return lines.join("\n");
}

function resolveConstructorArgs(
  deployment: SepoliaDeploymentFile,
  name: ContractKey
): unknown[] {
  const saved = deployment.constructorArgs?.[name];
  if (Array.isArray(saved) && saved.length > 0) {
    return saved;
  }

  if (name === "CreatorRegistry") {
    return [deployment.deployer];
  }
  if (name === "RewardToken") {
    return [deployment.rewardTokenName, deployment.rewardTokenSymbol, deployment.deployer];
  }
  return [
    deployment.contracts.CreatorRegistry.address,
    deployment.contracts.RewardToken.address,
    deployment.rewardRate,
    deployment.deployer
  ];
}

async function verifySingleContract(
  name: ContractKey,
  address: string,
  constructorArguments: unknown[],
  deployTxHash: string | null
): Promise<ContractVerificationRecord> {
  const etherscanCodeUrl = `${ETHERSCAN_BASE_URL}/address/${address}#code`;
  const deployTxUrl = deployTxHash ? `${ETHERSCAN_BASE_URL}/tx/${deployTxHash}` : null;

  console.log(`[verify-sepolia] Verifying ${name} at ${address}...`);
  try {
    await hre.run("verify:verify", {
      address,
      constructorArguments
    });
    console.log(`[verify-sepolia] [OK] ${name} verified: ${etherscanCodeUrl}`);
    return {
      name,
      address,
      constructorArgs: constructorArguments,
      deployTxHash,
      deployTxUrl,
      etherscanCodeUrl,
      status: "verified",
      verified: true,
      message: "Verified successfully on Etherscan"
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const normalized = message.toLowerCase();
    if (
      normalized.includes("already verified") ||
      normalized.includes("source code already verified")
    ) {
      console.log(`[verify-sepolia] [OK] ${name} is already verified: ${etherscanCodeUrl}`);
      return {
        name,
        address,
        constructorArgs: constructorArguments,
        deployTxHash,
        deployTxUrl,
        etherscanCodeUrl,
        status: "already_verified",
        verified: true,
        message: "Contract source code already verified on Etherscan"
      };
    }

    console.error(`[verify-sepolia] [FAIL] ${name} verification failed: ${message}`);
    return {
      name,
      address,
      constructorArgs: constructorArguments,
      deployTxHash,
      deployTxUrl,
      etherscanCodeUrl,
      status: "failed",
      verified: false,
      message
    };
  }
}

async function main(): Promise<void> {
  const deploymentsPath = path.resolve(process.cwd(), "deployments", "sepolia.json");
  if (!fs.existsSync(deploymentsPath)) {
    throw new Error(
      `Sepolia deployment file not found at ${deploymentsPath}. ` +
        `Deploy production contracts to Sepolia first ('npm run deploy:sepolia').`
    );
  }

  const apiKey = (process.env.ETHERSCAN_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error(
      "ETHERSCAN_API_KEY is not configured in .env. Set ETHERSCAN_API_KEY before running verification."
    );
  }

  const networkInfo = await ethers.provider.getNetwork();
  const connectedChainId = Number(networkInfo.chainId);
  if (connectedChainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(
      `Connected network chainId is ${connectedChainId} (${hre.network.name}), expected Sepolia (${SEPOLIA_CHAIN_ID}). ` +
        `Run with '--network sepolia': npx hardhat run scripts/verify-sepolia.ts --network sepolia`
    );
  }

  const raw = fs.readFileSync(deploymentsPath, "utf8");
  const deployment = JSON.parse(raw) as SepoliaDeploymentFile;

  if (
    deployment.chainId !== SEPOLIA_CHAIN_ID ||
    !deployment.contracts?.CreatorRegistry?.address ||
    !deployment.contracts?.RewardToken?.address ||
    !deployment.contracts?.Crowdfunding?.address
  ) {
    throw new Error(
      `Invalid Sepolia deployment file at ${deploymentsPath} (expected chainId=${SEPOLIA_CHAIN_ID} and 3 production contracts).`
    );
  }

  console.log("=== CrowdFund dApp — Standalone Sepolia Etherscan Verification ===");
  console.log(`Deployments file: ${deploymentsPath}`);
  console.log(`Network:          ${deployment.network} (chainId=${connectedChainId})`);
  console.log(`Deployer:         ${deployment.deployer}\n`);

  const creatorRegistryRec = await verifySingleContract(
    "CreatorRegistry",
    deployment.contracts.CreatorRegistry.address,
    resolveConstructorArgs(deployment, "CreatorRegistry"),
    deployment.txHashes?.CreatorRegistry ?? null
  );

  const rewardTokenRec = await verifySingleContract(
    "RewardToken",
    deployment.contracts.RewardToken.address,
    resolveConstructorArgs(deployment, "RewardToken"),
    deployment.txHashes?.RewardToken ?? null
  );

  const crowdfundingRec = await verifySingleContract(
    "Crowdfunding",
    deployment.contracts.Crowdfunding.address,
    resolveConstructorArgs(deployment, "Crowdfunding"),
    deployment.txHashes?.Crowdfunding ?? null
  );

  const allVerified =
    creatorRegistryRec.verified && rewardTokenRec.verified && crowdfundingRec.verified;

  const grantMinterRoleTxHash = deployment.txHashes?.grantMinterRole ?? null;
  const report: VerificationReport = {
    verifiedAt: new Date().toISOString(),
    network: deployment.network,
    chainId: SEPOLIA_CHAIN_ID,
    deployBlock: deployment.deployBlock,
    deployer: deployment.deployer,
    grantMinterRoleTxHash,
    grantMinterRoleTxUrl: grantMinterRoleTxHash
      ? `${ETHERSCAN_BASE_URL}/tx/${grantMinterRoleTxHash}`
      : null,
    allVerified,
    contracts: {
      CreatorRegistry: creatorRegistryRec,
      RewardToken: rewardTokenRec,
      Crowdfunding: crowdfundingRec
    }
  };

  const evidenceDir = path.resolve(process.cwd(), "evidence", "deploy");
  fs.mkdirSync(evidenceDir, { recursive: true });

  const jsonPath = path.join(evidenceDir, "sepolia-verification.json");
  const mdPath = path.join(evidenceDir, "sepolia-verification.md");

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(mdPath, buildMarkdownReport(report), "utf8");

  console.log(`\nSaved verification evidence:`);
  console.log(`  - ${jsonPath}`);
  console.log(`  - ${mdPath}`);

  if (!allVerified) {
    console.error("\nOne or more contracts failed verification. Inspect the report above and retry.");
    process.exit(1);
  }

  console.log("\n=== All 3 Sepolia Production Contracts Verified Successfully ===");
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[verify-sepolia] Error: ${message}`);
  process.exit(1);
});
