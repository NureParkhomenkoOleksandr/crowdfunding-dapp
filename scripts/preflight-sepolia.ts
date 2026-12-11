import * as cp from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";
import { JsonRpcProvider, Wallet, formatEther, formatUnits, parseEther } from "ethers";
import { IpfsService } from "../ipfs/ipfsService";

dotenv.config();

type CheckStatus = "PASS" | "WARN" | "FAIL";

interface CheckResult {
  section: string;
  name: string;
  status: CheckStatus;
  details: string;
  action?: string;
}

const SEPOLIA_CHAIN_ID = 11155111n;
const MAINNET_CHAIN_ID = 1n;
const ESTIMATED_DEPLOY_GAS = 4_300_000n;
const MIN_BALANCE_FLOOR_WEI = parseEther("0.015");
const PRIVATE_KEY_REGEX = /^0x[0-9a-fA-F]{64}$/;
const HARDCODED_PK_REGEX =
  /\b(?:DEPLOYER_PRIVATE_KEY|privateKey|private_key)\b\s*[:=]\s*["']?0x[0-9a-fA-F]{64}["']?/i;
const JWT_TOKEN_REGEX = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function redactUrlCredentials(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const displayPath = parsed.pathname.length > 1 ? "/<redacted>" : "";
    return `${parsed.protocol}//${parsed.host}${displayPath}`;
  } catch {
    return "<invalid-url>";
  }
}

function listFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function formatEthFixed(wei: bigint, decimals = 6): string {
  const full = formatEther(wei);
  const [whole, frac = ""] = full.split(".");
  if (!frac) {
    return whole;
  }
  const trimmed = frac.slice(0, decimals).replace(/0+$/, "");
  return trimmed ? `${whole}.${trimmed}` : whole;
}

async function main(): Promise<void> {
  const results: CheckResult[] = [];
  const record = (entry: CheckResult): void => {
    results.push(entry);
    const tag = `[${entry.status}]`.padEnd(6);
    console.log(`${tag} [${entry.section}] ${entry.name}: ${entry.details}`);
  };

  console.log("=== CrowdFund dApp — Sepolia Preflight Check (Read-Only, 0 TX) ===\n");

  const cwd = process.cwd();
  const envPath = path.join(cwd, ".env");
  const envFileExists = fs.existsSync(envPath);
  if (!envFileExists) {
    record({
      section: "ENV",
      name: ".env file",
      status: "WARN",
      details: "No .env file found in workspace root (relying on process environment variables).",
      action: "Copy .env.example to .env and fill in Sepolia credentials."
    });
  } else {
    record({
      section: "ENV",
      name: ".env file",
      status: "PASS",
      details: "Found .env file in workspace root."
    });
  }

  // ---------------------------------------------------------------------------
  // a. .env variables validation
  // ---------------------------------------------------------------------------
  const sepoliaRpcUrl = (process.env.SEPOLIA_RPC_URL || "").trim();
  const rpcUrlValid = Boolean(sepoliaRpcUrl) && isValidHttpUrl(sepoliaRpcUrl);
  if (rpcUrlValid) {
    record({
      section: "ENV",
      name: "SEPOLIA_RPC_URL",
      status: "PASS",
      details: `Valid HTTP(S) RPC endpoint (${redactUrlCredentials(sepoliaRpcUrl)})`
    });
  } else {
    record({
      section: "ENV",
      name: "SEPOLIA_RPC_URL",
      status: "FAIL",
      details: sepoliaRpcUrl
        ? "Invalid URL format (must start with http:// or https://)."
        : "Not configured.",
      action: "Set SEPOLIA_RPC_URL in .env to a valid Sepolia RPC URL (Alchemy, Infura, or PublicNode)."
    });
  }

  const KNOWN_HARDHAT_ADDRESSES = new Set([
    "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
    "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
    "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
    "0x90f79bf6eb2c4f870365e785982e1f101e93b906"
  ]);

  const rawPrivateKey = (
    process.env.DEPLOYER_PRIVATE_KEY ||
    process.env.SEPOLIA_PRIVATE_KEY ||
    ""
  ).trim();
  const keyVarLabel = process.env.DEPLOYER_PRIVATE_KEY
    ? "DEPLOYER_PRIVATE_KEY"
    : process.env.SEPOLIA_PRIVATE_KEY
      ? "SEPOLIA_PRIVATE_KEY"
      : "DEPLOYER_PRIVATE_KEY";
  let deployerAddress: string | null = null;
  if (!rawPrivateKey) {
    record({
      section: "ENV",
      name: "DEPLOYER_PRIVATE_KEY",
      status: "FAIL",
      details: "Not configured (accepts DEPLOYER_PRIVATE_KEY or SEPOLIA_PRIVATE_KEY).",
      action:
        "Set DEPLOYER_PRIVATE_KEY (or SEPOLIA_PRIVATE_KEY) in .env (0x + 64 hex characters) for a dedicated Sepolia testnet wallet."
    });
  } else if (!PRIVATE_KEY_REGEX.test(rawPrivateKey)) {
    record({
      section: "ENV",
      name: keyVarLabel,
      status: "FAIL",
      details: "Invalid format (expected 0x followed by 64 hexadecimal characters).",
      action: `Fix ${keyVarLabel} in .env to strict 0x + 64 hex chars format.`
    });
  } else {
    try {
      const derived = new Wallet(rawPrivateKey).address;
      if (KNOWN_HARDHAT_ADDRESSES.has(derived.toLowerCase())) {
        record({
          section: "ENV",
          name: keyVarLabel,
          status: "FAIL",
          details: `Derived address ${derived} is a publicly known Hardhat default account — forbidden on Sepolia!`,
          action: "Use a dedicated private Sepolia testnet wallet instead of a public Hardhat key."
        });
      } else {
        deployerAddress = derived;
        record({
          section: "ENV",
          name: keyVarLabel,
          status: "PASS",
          details: `Valid private key format; derived public deployer address: ${deployerAddress}`
        });
      }
    } catch {
      record({
        section: "ENV",
        name: keyVarLabel,
        status: "FAIL",
        details: `Could not derive Ethereum wallet from ${keyVarLabel}.`,
        action: `Verify ${keyVarLabel} in .env is a valid secp256k1 private key.`
      });
    }
  }

  const etherscanApiKey = (process.env.ETHERSCAN_API_KEY || "").trim();
  if (etherscanApiKey) {
    record({
      section: "ENV",
      name: "ETHERSCAN_API_KEY",
      status: "PASS",
      details: `Configured (${etherscanApiKey.length} chars, value hidden)`
    });
  } else {
    record({
      section: "ENV",
      name: "ETHERSCAN_API_KEY",
      status: "FAIL",
      details: "Not configured (required for Etherscan V2 contract verification).",
      action: "Set ETHERSCAN_API_KEY in .env from https://etherscan.io/apidashboard."
    });
  }

  const rewardTokenName = (process.env.REWARD_TOKEN_NAME || "CrowdFund Reward").trim();
  if (rewardTokenName) {
    record({
      section: "ENV",
      name: "REWARD_TOKEN_NAME",
      status: "PASS",
      details: process.env.REWARD_TOKEN_NAME
        ? `"${rewardTokenName}"`
        : `"${rewardTokenName}" (default)`
    });
  } else {
    record({
      section: "ENV",
      name: "REWARD_TOKEN_NAME",
      status: "FAIL",
      details: "Must be non-empty.",
      action: "Set REWARD_TOKEN_NAME in .env (e.g., CrowdFund Reward)."
    });
  }

  const rewardTokenSymbol = (process.env.REWARD_TOKEN_SYMBOL || "CFR").trim();
  if (rewardTokenSymbol) {
    record({
      section: "ENV",
      name: "REWARD_TOKEN_SYMBOL",
      status: "PASS",
      details: process.env.REWARD_TOKEN_SYMBOL
        ? `"${rewardTokenSymbol}"`
        : `"${rewardTokenSymbol}" (default)`
    });
  } else {
    record({
      section: "ENV",
      name: "REWARD_TOKEN_SYMBOL",
      status: "FAIL",
      details: "Must be non-empty.",
      action: "Set REWARD_TOKEN_SYMBOL in .env (e.g., CFR)."
    });
  }

  const rewardRateRaw = (process.env.REWARD_RATE || "100").trim();
  let rewardRateValid = false;
  try {
    if (/^\d+$/.test(rewardRateRaw)) {
      const rate = BigInt(rewardRateRaw);
      rewardRateValid = rate > 0n;
    }
  } catch {
    rewardRateValid = false;
  }
  if (rewardRateValid) {
    record({
      section: "ENV",
      name: "REWARD_RATE",
      status: "PASS",
      details: process.env.REWARD_RATE ? `${rewardRateRaw}` : `${rewardRateRaw} (default)`
    });
  } else {
    record({
      section: "ENV",
      name: "REWARD_RATE",
      status: "FAIL",
      details: `Invalid value "${rewardRateRaw}" (must be an integer > 0).`,
      action: "Set REWARD_RATE in .env to a positive integer (e.g., 100)."
    });
  }

  // ---------------------------------------------------------------------------
  // b. Live RPC connectivity & chainId verification
  // ---------------------------------------------------------------------------
  let provider: JsonRpcProvider | null = null;
  let rpcVerifiedSepolia = false;

  if (!rpcUrlValid) {
    record({
      section: "RPC",
      name: "Sepolia RPC connectivity",
      status: "FAIL",
      details: "Skipped because SEPOLIA_RPC_URL is invalid or missing.",
      action: "Provide a valid SEPOLIA_RPC_URL in .env."
    });
  } else {
    provider = new JsonRpcProvider(sepoliaRpcUrl);
    try {
      const network = await withTimeout(provider.getNetwork(), 12_000, "provider.getNetwork()");
      const blockNumber = await withTimeout(
        provider.getBlockNumber(),
        12_000,
        "provider.getBlockNumber()"
      );

      if (network.chainId === MAINNET_CHAIN_ID) {
        record({
          section: "RPC",
          name: "Chain ID safety guard",
          status: "FAIL",
          details:
            "REFUSED: RPC endpoint is Ethereum Mainnet (chainId=1). Mainnet deployments are strictly forbidden!",
          action: "Replace SEPOLIA_RPC_URL with a Sepolia testnet RPC endpoint (chainId=11155111)."
        });
      } else if (network.chainId !== SEPOLIA_CHAIN_ID) {
        record({
          section: "RPC",
          name: "Chain ID safety guard",
          status: "FAIL",
          details: `Unexpected chainId=${network.chainId} (${network.name}); expected Sepolia (11155111).`,
          action: "Point SEPOLIA_RPC_URL to Ethereum Sepolia (chainId=11155111)."
        });
      } else {
        rpcVerifiedSepolia = true;
        record({
          section: "RPC",
          name: "Sepolia RPC connectivity",
          status: "PASS",
          details: `Connected to Sepolia (chainId=${network.chainId}, latestBlock=${blockNumber})`
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      record({
        section: "RPC",
        name: "Sepolia RPC connectivity",
        status: "FAIL",
        details: `Failed to connect to SEPOLIA_RPC_URL: ${message}`,
        action: "Verify network access and SEPOLIA_RPC_URL endpoint availability."
      });
    }
  }

  // ---------------------------------------------------------------------------
  // c. Deployer balance & gas cost estimate
  // ---------------------------------------------------------------------------
  if (!rpcVerifiedSepolia || !provider || !deployerAddress) {
    record({
      section: "FUNDS",
      name: "Deployer Sepolia ETH balance",
      status: "FAIL",
      details: "Skipped until both SEPOLIA_RPC_URL (Sepolia) and DEPLOYER_PRIVATE_KEY are valid.",
      action: "Fix RPC and deployer private key configuration, then re-run preflight."
    });
  } else {
    try {
      const [balanceWei, feeData] = await Promise.all([
        withTimeout(provider.getBalance(deployerAddress), 12_000, "provider.getBalance()"),
        withTimeout(provider.getFeeData(), 12_000, "provider.getFeeData()")
      ]);

      const effectiveGasPrice = feeData.maxFeePerGas ?? feeData.gasPrice;
      if (!effectiveGasPrice || effectiveGasPrice <= 0n) {
        record({
          section: "FUNDS",
          name: "Deployer Sepolia ETH balance",
          status: "FAIL",
          details: `Balance is ${formatEthFixed(balanceWei)} ETH, but RPC returned no valid gas price / maxFeePerGas.`,
          action: "Try an alternative Sepolia RPC endpoint that supports EIP-1559 fee queries."
        });
      } else {
        const estimatedCostWei = ESTIMATED_DEPLOY_GAS * effectiveGasPrice;
        const bufferedCostWei = (estimatedCostWei * 15n) / 10n;
        const requiredBalanceWei =
          bufferedCostWei > MIN_BALANCE_FLOOR_WEI ? bufferedCostWei : MIN_BALANCE_FLOOR_WEI;

        const gasPriceGwei = Number(formatUnits(effectiveGasPrice, "gwei")).toFixed(3);
        const summaryText =
          `address=${deployerAddress}, balance=${formatEthFixed(balanceWei)} ETH, ` +
          `gasPrice=${gasPriceGwei} gwei, estDeployCost(~4.3M gas)=${formatEthFixed(estimatedCostWei)} ETH, ` +
          `minRequired(max(1.5x, 0.015 ETH))=${formatEthFixed(requiredBalanceWei)} ETH`;

        if (balanceWei >= requiredBalanceWei) {
          record({
            section: "FUNDS",
            name: "Deployer Sepolia ETH balance",
            status: "PASS",
            details: summaryText
          });
        } else {
          record({
            section: "FUNDS",
            name: "Deployer Sepolia ETH balance",
            status: "FAIL",
            details: `Insufficient Sepolia ETH (${summaryText})`,
            action: `Fund ${deployerAddress} with at least ${formatEthFixed(requiredBalanceWei)} Sepolia ETH from a testnet faucet.`
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      record({
        section: "FUNDS",
        name: "Deployer Sepolia ETH balance",
        status: "FAIL",
        details: `Failed to query deployer balance or fee data: ${message}`,
        action: "Verify Sepolia RPC connectivity and retry."
      });
    }
  }

  if (provider) {
    provider.destroy();
  }

  // ---------------------------------------------------------------------------
  // d. IPFS configuration check
  // ---------------------------------------------------------------------------
  const ipfsService = new IpfsService();
  const ipfsCheck = await ipfsService.checkConnectivity();
  if (ipfsCheck.mode === "local") {
    record({
      section: "IPFS",
      name: "IPFS storage mode",
      status: "WARN",
      details: `${ipfsCheck.details}. Local mode is offline and NOT accessible on public Sepolia gateways.`,
      action:
        "For real IPFS storage on Sepolia, set IPFS_MODE=pinata (with PINATA_JWT) or IPFS_MODE=kubo (start local node via docker compose -f docker-compose.ipfs.yml up -d)."
    });
  } else if (ipfsCheck.ok) {
    record({
      section: "IPFS",
      name: `IPFS connectivity (${ipfsCheck.mode})`,
      status: "PASS",
      details: ipfsCheck.details
    });
  } else {
    record({
      section: "IPFS",
      name: `IPFS connectivity (${ipfsCheck.mode})`,
      status: "FAIL",
      details: ipfsCheck.details,
      action:
        ipfsCheck.mode === "pinata"
          ? "Set a valid PINATA_JWT in .env or switch IPFS_MODE=kubo with a running Kubo daemon."
          : "Start local Kubo daemon (docker compose -f docker-compose.ipfs.yml up -d) or check IPFS_API_URL."
    });
  }

  // ---------------------------------------------------------------------------
  // e. Secret hygiene check
  // ---------------------------------------------------------------------------
  const gitignorePath = path.join(cwd, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    record({
      section: "HYGIENE",
      name: ".gitignore protects .env",
      status: "FAIL",
      details: ".gitignore file is missing.",
      action: "Create .gitignore containing '.env' so secrets can never be committed."
    });
  } else {
    const gitignoreLines = fs
      .readFileSync(gitignorePath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim());
    const ignoresEnv = gitignoreLines.some((line) => line === ".env" || line === "/.env");
    if (ignoresEnv) {
      record({
        section: "HYGIENE",
        name: ".gitignore protects .env",
        status: "PASS",
        details: ".env is listed in .gitignore."
      });
    } else {
      record({
        section: "HYGIENE",
        name: ".gitignore protects .env",
        status: "FAIL",
        details: ".env is NOT listed in .gitignore.",
        action: "Add '.env' to .gitignore immediately."
      });
    }
  }

  try {
    const trackedEnv = cp
      .execFileSync("git", ["ls-files", ".env"], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"]
      })
      .trim();
    if (trackedEnv) {
      record({
        section: "HYGIENE",
        name: "Git tracking check (.env)",
        status: "FAIL",
        details: ".env IS tracked by Git!",
        action: "Untrack .env immediately with 'git rm --cached .env' and rotate any exposed keys."
      });
    } else {
      record({
        section: "HYGIENE",
        name: "Git tracking check (.env)",
        status: "PASS",
        details: ".env is not tracked by Git."
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    record({
      section: "HYGIENE",
      name: "Git tracking check (.env)",
      status: "WARN",
      details: `Could not run 'git ls-files .env': ${message}`,
      action: "Ensure .env is never staged or committed to version control."
    });
  }

  const scanDirs = [path.join(cwd, "deployments"), path.join(cwd, "scripts")];
  const filesToScan = scanDirs.flatMap((dir) => listFilesRecursive(dir));
  const pinataJwt = (process.env.PINATA_JWT || "").trim();
  const leakFindings: string[] = [];

  for (const filePath of filesToScan) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }
    const relPath = path.relative(cwd, filePath).replace(/\\/g, "/");

    if (
      rawPrivateKey &&
      PRIVATE_KEY_REGEX.test(rawPrivateKey) &&
      (content.toLowerCase().includes(rawPrivateKey.toLowerCase()) ||
        content.toLowerCase().includes(rawPrivateKey.slice(2).toLowerCase()))
    ) {
      leakFindings.push(`${relPath}: contains configured DEPLOYER_PRIVATE_KEY`);
    }
    if (pinataJwt.length >= 20 && content.includes(pinataJwt)) {
      leakFindings.push(`${relPath}: contains configured PINATA_JWT`);
    }
    if (etherscanApiKey.length >= 16 && content.includes(etherscanApiKey)) {
      leakFindings.push(`${relPath}: contains configured ETHERSCAN_API_KEY`);
    }
    if (HARDCODED_PK_REGEX.test(content)) {
      leakFindings.push(`${relPath}: matches hardcoded private key assignment pattern`);
    }
    if (JWT_TOKEN_REGEX.test(content)) {
      leakFindings.push(`${relPath}: matches embedded JWT token pattern`);
    }
  }

  if (leakFindings.length === 0) {
    record({
      section: "HYGIENE",
      name: "Secret scan (deployments/ & scripts/)",
      status: "PASS",
      details: `Scanned ${filesToScan.length} file(s); no private keys or JWTs detected.`
    });
  } else {
    record({
      section: "HYGIENE",
      name: "Secret scan (deployments/ & scripts/)",
      status: "FAIL",
      details: `Potential secret leak(s) detected: ${leakFindings.join("; ")}`,
      action: "Remove all secrets from tracked files immediately and rotate compromised credentials."
    });
  }

  // ---------------------------------------------------------------------------
  // Summary & exit code
  // ---------------------------------------------------------------------------
  const passCount = results.filter((r) => r.status === "PASS").length;
  const warnCount = results.filter((r) => r.status === "WARN").length;
  const failCount = results.filter((r) => r.status === "FAIL").length;

  console.log("\n=== Preflight Summary ===");
  console.log(`PASS: ${passCount} | WARN: ${warnCount} | FAIL: ${failCount}`);

  const actionItems = results
    .filter((r) => (r.status === "FAIL" || r.status === "WARN") && r.action)
    .map((r) => `- [${r.status}] ${r.name}: ${r.action}`);

  if (actionItems.length > 0) {
    console.log("\nAction items:");
    for (const item of actionItems) {
      console.log(item);
    }
  }

  if (failCount > 0) {
    console.log("\nPreflight FAILED. Resolve all [FAIL] items before deploying to Sepolia.");
    process.exit(1);
  }

  console.log("\nPreflight PASSED. Ready for Sepolia deployment (npm run deploy:sepolia).");
  process.exit(0);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Preflight crashed unexpectedly: ${message}`);
  process.exit(1);
});
