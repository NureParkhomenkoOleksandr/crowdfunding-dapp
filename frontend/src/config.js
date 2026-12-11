/**
 * Configuration loader and network registry for CrowdFund dApp.
 */

export const INDEXER_URL = (
  import.meta.env.VITE_INDEXER_URL || "http://127.0.0.1:4000"
).replace(/\/+$/, "");

export const DEFAULT_RPC_URL =
  import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545";

export const CAMPAIGNS_PAGE_SIZE = 6;
export const CREATORS_PAGE_SIZE = 20;

export const NETWORKS = {
  31337: {
    chainId: 31337,
    chainIdHex: "0x7a69",
    name: "Localhost Hardhat",
    shortName: "Hardhat Local",
    rpcUrls: [DEFAULT_RPC_URL],
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    blockExplorerUrl: null,
  },
  11155111: {
    chainId: 11155111,
    chainIdHex: "0xaa36a7",
    name: "Ethereum Sepolia",
    shortName: "Sepolia",
    rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
    nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
    blockExplorerUrl: "https://sepolia.etherscan.io",
  },
};

export function getNetworkMeta(chainId) {
  const numericId = Number(chainId);
  if (NETWORKS[numericId]) {
    return NETWORKS[numericId];
  }
  return {
    chainId: numericId,
    chainIdHex: `0x${numericId.toString(16)}`,
    name: `Мережа #${numericId}`,
    shortName: `Chain ${numericId}`,
    rpcUrls: [],
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    blockExplorerUrl: null,
  };
}

export function getExplorerTxUrl(chainId, txHash) {
  const meta = getNetworkMeta(chainId);
  if (!meta.blockExplorerUrl || !txHash) return null;
  return `${meta.blockExplorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(chainId, address) {
  const meta = getNetworkMeta(chainId);
  if (!meta.blockExplorerUrl || !address) return null;
  return `${meta.blockExplorerUrl}/address/${address}`;
}

/**
 * Loads deployed contract addresses and ABIs from `/deployments.json`.
 */
export async function loadDeploymentConfig() {
  const response = await fetch(`/deployments.json?t=${Date.now()}`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `Не вдалося завантажити /deployments.json (HTTP ${response.status}). Виконайте розгортання контрактів (npm run deploy:local).`
    );
  }

  const data = await response.json();
  if (
    !data?.contracts?.CreatorRegistry?.address ||
    !data?.contracts?.RewardToken?.address ||
    !data?.contracts?.Crowdfunding?.address
  ) {
    throw new Error(
      "Файл /deployments.json має некоректний формат: відсутні адреси виробничих контрактів."
    );
  }

  return data;
}
