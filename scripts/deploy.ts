import * as fs from "node:fs";
import * as path from "node:path";
import hre, { ethers } from "hardhat";
import * as dotenv from "dotenv";
import { IpfsService } from "../ipfs/ipfsService";

dotenv.config();

interface ExportedContractInfo {
  address: string;
  abi: unknown[];
}

interface ExportedDeployment {
  network: string;
  chainId: number;
  deployedAt: string;
  deployBlock: number;
  deployer: string;
  rewardTokenName: string;
  rewardTokenSymbol: string;
  rewardRate: string;
  txHashes: {
    CreatorRegistry: string;
    RewardToken: string;
    Crowdfunding: string;
    grantMinterRole: string;
  };
  constructorArgs: {
    CreatorRegistry: [string];
    RewardToken: [string, string, string];
    Crowdfunding: [string, string, string, string];
  };
  contracts: {
    CreatorRegistry: ExportedContractInfo;
    RewardToken: ExportedContractInfo;
    Crowdfunding: ExportedContractInfo;
  };
}

async function verifyContract(
  name: string,
  address: string,
  constructorArguments: unknown[]
): Promise<void> {
  try {
    console.log(`[verify] Verifying ${name} at ${address}...`);
    await hre.run("verify:verify", {
      address,
      constructorArguments
    });
    console.log(`[verify] ${name} verified successfully.`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.toLowerCase().includes("already verified")) {
      console.log(`[verify] ${name} is already verified.`);
    } else {
      console.warn(`[verify] ${name} verification warning: ${message}`);
    }
  }
}

async function main(): Promise<void> {
  const rewardTokenName = (process.env.REWARD_TOKEN_NAME || "CrowdFund Reward").trim();
  const rewardTokenSymbol = (process.env.REWARD_TOKEN_SYMBOL || "CFR").trim();
  const rewardRateRaw = (process.env.REWARD_RATE || "100").trim();
  const rewardRate = BigInt(rewardRateRaw);

  if (!rewardTokenName || !rewardTokenSymbol) {
    throw new Error("REWARD_TOKEN_NAME and REWARD_TOKEN_SYMBOL must be non-empty");
  }
  if (rewardRate <= 0n) {
    throw new Error("REWARD_RATE must be a positive integer");
  }

  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer signer available. Check network configuration and DEPLOYER_PRIVATE_KEY in .env."
    );
  }

  const networkInfo = await ethers.provider.getNetwork();
  const chainId = Number(networkInfo.chainId);
  const networkName = hre.network.name;
  if (chainId === 1) {
    throw new Error("Refusing deployment to Ethereum Mainnet (chainId=1).");
  }
  const isLocalNetwork = chainId === 31337;
  const isSepolia = chainId === 11155111;

  console.log(`=== CrowdFund dApp Production Deployment ===`);
  console.log(`Network:   ${networkName} (chainId=${chainId})`);
  console.log(`Deployer:  ${deployer.address}`);
  console.log(`Token:     ${rewardTokenName} (${rewardTokenSymbol}), rewardRate=${rewardRate}`);

  // 1. Deploy CreatorRegistry
  const creatorRegistryArgs: [string] = [deployer.address];
  const CreatorRegistryFactory = await ethers.getContractFactory("CreatorRegistry");
  const creatorRegistry = await CreatorRegistryFactory.deploy(...creatorRegistryArgs);
  const creatorRegistryTx = creatorRegistry.deploymentTransaction();
  const creatorRegistryReceipt = creatorRegistryTx ? await creatorRegistryTx.wait() : null;
  await creatorRegistry.waitForDeployment();
  const creatorRegistryAddress = await creatorRegistry.getAddress();
  const creatorRegistryTxHash = creatorRegistryReceipt?.hash ?? creatorRegistryTx?.hash ?? "";
  const deployBlock =
    creatorRegistryReceipt?.blockNumber ?? (await ethers.provider.getBlockNumber());
  console.log(
    `CreatorRegistry deployed: ${creatorRegistryAddress} (block ${deployBlock}, tx=${creatorRegistryTxHash})`
  );

  // 2. Deploy RewardToken
  const rewardTokenArgs: [string, string, string] = [
    rewardTokenName,
    rewardTokenSymbol,
    deployer.address
  ];
  const RewardTokenFactory = await ethers.getContractFactory("RewardToken");
  const rewardToken = await RewardTokenFactory.deploy(...rewardTokenArgs);
  const rewardTokenTx = rewardToken.deploymentTransaction();
  const rewardTokenReceipt = rewardTokenTx ? await rewardTokenTx.wait() : null;
  await rewardToken.waitForDeployment();
  const rewardTokenAddress = await rewardToken.getAddress();
  const rewardTokenTxHash = rewardTokenReceipt?.hash ?? rewardTokenTx?.hash ?? "";
  console.log(`RewardToken deployed:     ${rewardTokenAddress} (tx=${rewardTokenTxHash})`);

  // 3. Deploy Crowdfunding
  const crowdfundingArgs: [string, string, string, string] = [
    creatorRegistryAddress,
    rewardTokenAddress,
    rewardRate.toString(),
    deployer.address
  ];
  const CrowdfundingFactory = await ethers.getContractFactory("Crowdfunding");
  const crowdfunding = await CrowdfundingFactory.deploy(
    creatorRegistryAddress,
    rewardTokenAddress,
    rewardRate,
    deployer.address
  );
  const crowdfundingTx = crowdfunding.deploymentTransaction();
  const crowdfundingReceipt = crowdfundingTx ? await crowdfundingTx.wait() : null;
  await crowdfunding.waitForDeployment();
  const crowdfundingAddress = await crowdfunding.getAddress();
  const crowdfundingTxHash = crowdfundingReceipt?.hash ?? crowdfundingTx?.hash ?? "";
  console.log(`Crowdfunding deployed:    ${crowdfundingAddress} (tx=${crowdfundingTxHash})`);

  // 4. Wire MINTER_ROLE on RewardToken -> Crowdfunding
  const minterRole = await rewardToken.MINTER_ROLE();
  const grantTx = await rewardToken.grantRole(minterRole, crowdfundingAddress);
  const grantReceipt = await grantTx.wait();
  const grantMinterRoleTxHash = grantReceipt?.hash ?? grantTx.hash;
  const hasMinterRole = await rewardToken.hasRole(minterRole, crowdfundingAddress);
  if (!hasMinterRole) {
    throw new Error("Failed to grant MINTER_ROLE to Crowdfunding contract");
  }
  console.log(
    `Wired MINTER_ROLE on RewardToken -> ${crowdfundingAddress} (tx=${grantMinterRoleTxHash})`
  );

  // 5. Optional deployer creator registration (default ON for local demo, default OFF for Sepolia)
  const shouldRegisterDeployer = isLocalNetwork
    ? process.env.REGISTER_DEPLOYER_CREATOR !== "false"
    : process.env.REGISTER_DEPLOYER_CREATOR === "true";

  if (shouldRegisterDeployer) {
    const ipfsService = new IpfsService();
    const profileUpload = await ipfsService.uploadMetadata({
      title: "Platform Admin Creator",
      description: `Initial authorized platform creator profile for ${deployer.address} on ${networkName}.`,
      category: "CreatorProfile"
    });
    const profileCid = profileUpload.cid;
    const registerTx = await creatorRegistry.registerCreator(
      deployer.address,
      "Platform Admin Creator",
      profileCid
    );
    await registerTx.wait();
    console.log(
      `Registered deployer as initial active creator (${deployer.address}, cid=${profileCid}, ipfsMode=${profileUpload.mode})`
    );
  }

  // 6. Export deployment artifacts (production contracts ONLY)
  const creatorRegistryArtifact = await hre.artifacts.readArtifact("CreatorRegistry");
  const rewardTokenArtifact = await hre.artifacts.readArtifact("RewardToken");
  const crowdfundingArtifact = await hre.artifacts.readArtifact("Crowdfunding");

  const exported: ExportedDeployment = {
    network: networkName,
    chainId,
    deployedAt: new Date().toISOString(),
    deployBlock,
    deployer: deployer.address,
    rewardTokenName,
    rewardTokenSymbol,
    rewardRate: rewardRate.toString(),
    txHashes: {
      CreatorRegistry: creatorRegistryTxHash,
      RewardToken: rewardTokenTxHash,
      Crowdfunding: crowdfundingTxHash,
      grantMinterRole: grantMinterRoleTxHash
    },
    constructorArgs: {
      CreatorRegistry: creatorRegistryArgs,
      RewardToken: rewardTokenArgs,
      Crowdfunding: crowdfundingArgs
    },
    contracts: {
      CreatorRegistry: {
        address: creatorRegistryAddress,
        abi: creatorRegistryArtifact.abi
      },
      RewardToken: {
        address: rewardTokenAddress,
        abi: rewardTokenArtifact.abi
      },
      Crowdfunding: {
        address: crowdfundingAddress,
        abi: crowdfundingArtifact.abi
      }
    }
  };

  const deploymentsDir = path.resolve(process.cwd(), "deployments");
  const networkDeploymentPath = path.join(deploymentsDir, `${networkName}.json`);
  const frontendPublicDir = path.resolve(process.cwd(), "frontend", "public");
  const frontendDeploymentPath = path.join(frontendPublicDir, "deployments.json");

  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.mkdirSync(frontendPublicDir, { recursive: true });

  const serialized = JSON.stringify(exported, null, 2);
  fs.writeFileSync(networkDeploymentPath, serialized, "utf8");
  fs.writeFileSync(frontendDeploymentPath, serialized, "utf8");

  console.log(`Exported deployment JSON:`);
  console.log(`  - ${networkDeploymentPath}`);
  console.log(`  - ${frontendDeploymentPath}`);

  // 7. Etherscan verification on Sepolia when API key is configured
  if (isSepolia && process.env.ETHERSCAN_API_KEY) {
    if (crowdfundingTx) {
      console.log(`[verify] Waiting for 5 block confirmations before Etherscan verification...`);
      await crowdfundingTx.wait(5);
    }
    await verifyContract("CreatorRegistry", creatorRegistryAddress, creatorRegistryArgs);
    await verifyContract("RewardToken", rewardTokenAddress, rewardTokenArgs);
    await verifyContract("Crowdfunding", crowdfundingAddress, crowdfundingArgs);
  }

  console.log(`=== Deployment Completed Successfully ===`);
}

main().catch((err) => {
  console.error("Deployment failed:", err);
  process.exit(1);
});
