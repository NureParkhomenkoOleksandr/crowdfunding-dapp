import { ethers } from "ethers";
import {
  CAMPAIGNS_PAGE_SIZE,
  CREATORS_PAGE_SIZE,
  DEFAULT_RPC_URL,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  getNetworkMeta,
  INDEXER_URL,
  loadDeploymentConfig,
} from "./config.js";
import { decodeError } from "./errors.js";
import {
  fetchIndexedEvents,
  fetchIndexerHealth,
  fetchIpfsMetadata,
  getIpfsGatewayUrl,
  uploadMetadataToIpfs,
} from "./api.js";

// ============================================================================
// Application State
// ============================================================================

const CAMPAIGN_STATES = {
  0: { label: "Активна", badgeClass: "badge-active", key: "Active" },
  1: { label: "Успішна", badgeClass: "badge-successful", key: "Successful" },
  2: { label: "Провалена", badgeClass: "badge-failed", key: "Failed" },
  3: { label: "Виплачено", badgeClass: "badge-paidout", key: "PaidOut" },
};

const EVENT_LABELS_UK = {
  CampaignCreated: "Створення кампанії",
  ContributionReceived: "Внесок ETH",
  CampaignFinalized: "Фіналізація кампанії",
  FundsWithdrawn: "Виведення коштів",
  RefundClaimed: "Повернення внеску",
  RewardClaimed: "Отримання винагороди CFR",
  RewardsMinted: "Карбування токенів CFR",
  CreatorRegistered: "Реєстрація автора",
  CreatorStatusUpdated: "Зміна статусу автора",
  CreatorMetadataUpdated: "Оновлення профілю автора",
  Paused: "Аварійна пауза",
  Unpaused: "Відновлення роботи",
};

const state = {
  deployment: null,
  expectedChainId: 31337,

  // Read provider (always available via RPC or connected matching provider)
  readProvider: null,
  // Wallet provider & signer (MetaMask)
  browserProvider: null,
  signer: null,
  account: null,
  walletChainId: null,
  isWrongNetwork: false,

  // Contract instances (read-only)
  crowdfundingRead: null,
  creatorRegistryRead: null,
  rewardTokenRead: null,
  contractInterfaces: [],

  // On-chain live metrics
  chainTimestamp: Math.floor(Date.now() / 1000),
  rewardRate: 100n,
  tokenSymbol: "CFR",
  cfPaused: false,
  crPaused: false,
  totalCampaigns: 0,
  totalCreators: 0,

  // Current user roles & balances
  ethBalance: 0n,
  cfrBalance: 0n,
  roles: {
    isAdmin: false,
    isPauser: false,
    isActiveCreator: false,
  },

  // Campaigns pagination
  currentPage: 0,
  campaigns: [],

  // Creators cache
  creators: [],

  // Indexer history filters
  historyFilters: {
    eventName: "",
    campaignId: "",
    actor: "",
  },

  // Event listeners bookkeeping
  eventRefreshTimer: null,
  toastTimer: null,
  metamaskBound: false,
  isBusy: false,
};

// ============================================================================
// DOM References
// ============================================================================

const $ = (id) => document.getElementById(id);

const dom = {
  networkBadge: $("networkBadge"),
  networkBadgeText: $("networkBadgeText"),
  themeToggleBtn: $("themeToggleBtn"),
  connectWalletBtn: $("connectWalletBtn"),
  walletConnectedChip: $("walletConnectedChip"),
  walletAddressShort: $("walletAddressShort"),
  copyAccountBtn: $("copyAccountBtn"),

  accountBar: $("accountBar"),
  ethBalance: $("ethBalance"),
  cfrBalance: $("cfrBalance"),
  roleBadges: $("roleBadges"),

  wrongNetworkBanner: $("wrongNetworkBanner"),
  wrongNetworkText: $("wrongNetworkText"),
  switchNetworkBtn: $("switchNetworkBtn"),
  pausedBanner: $("pausedBanner"),
  readOnlyBanner: $("readOnlyBanner"),
  readOnlyConnectBtn: $("readOnlyConnectBtn"),
  setupErrorBanner: $("setupErrorBanner"),
  setupErrorText: $("setupErrorText"),
  retryInitBtn: $("retryInitBtn"),

  txBanner: $("txBanner"),
  txSpinner: $("txSpinner"),
  txBannerTitle: $("txBannerTitle"),
  txBannerMessage: $("txBannerMessage"),
  txBannerMeta: $("txBannerMeta"),
  txBannerCloseBtn: $("txBannerCloseBtn"),

  liveEventToast: $("liveEventToast"),
  liveEventToastText: $("liveEventToastText"),

  statCampaigns: $("statCampaigns"),
  statCreators: $("statCreators"),
  statRewardRate: $("statRewardRate"),
  statContractStatus: $("statContractStatus"),
  statNetworkLabel: $("statNetworkLabel"),
  contractsSummaryHint: $("contractsSummaryHint"),
  contractsInfoGrid: $("contractsInfoGrid"),

  campaignsTabCount: $("campaignsTabCount"),
  historyTabCount: $("historyTabCount"),

  // Campaigns tab
  paginationInfo: $("paginationInfo"),
  paginationInfoBottom: $("paginationInfoBottom"),
  prevPageBtn: $("prevPageBtn"),
  nextPageBtn: $("nextPageBtn"),
  prevPageBtnBottom: $("prevPageBtnBottom"),
  nextPageBtnBottom: $("nextPageBtnBottom"),
  campaignsFooterPagination: $("campaignsFooterPagination"),
  refreshCampaignsBtn: $("refreshCampaignsBtn"),
  campaignsGrid: $("campaignsGrid"),

  // Create campaign tab
  creatorRoleNotice: $("creatorRoleNotice"),
  creatorRoleNoticeText: $("creatorRoleNoticeText"),
  createCampaignForm: $("createCampaignForm"),
  campaignTitle: $("campaignTitle"),
  campaignCategory: $("campaignCategory"),
  campaignDescription: $("campaignDescription"),
  campaignGoal: $("campaignGoal"),
  durationInputs: $("durationInputs"),
  datetimeInputs: $("datetimeInputs"),
  campaignDurationValue: $("campaignDurationValue"),
  campaignDurationUnit: $("campaignDurationUnit"),
  campaignDeadlineDatetime: $("campaignDeadlineDatetime"),
  deadlineHint: $("deadlineHint"),
  ipfsPreviewBox: $("ipfsPreviewBox"),
  ipfsPreviewCid: $("ipfsPreviewCid"),
  ipfsPreviewLink: $("ipfsPreviewLink"),
  createCampaignBtn: $("createCampaignBtn"),

  // Admin tab
  adminRoleNotice: $("adminRoleNotice"),
  adminRoleNoticeText: $("adminRoleNoticeText"),
  registerCreatorForm: $("registerCreatorForm"),
  creatorAddress: $("creatorAddress"),
  fillSelfAddressBtn: $("fillSelfAddressBtn"),
  creatorName: $("creatorName"),
  creatorBio: $("creatorBio"),
  registerCreatorBtn: $("registerCreatorBtn"),
  cfPauseStatus: $("cfPauseStatus"),
  toggleCfPauseBtn: $("toggleCfPauseBtn"),
  crPauseStatus: $("crPauseStatus"),
  toggleCrPauseBtn: $("toggleCrPauseBtn"),
  refreshCreatorsBtn: $("refreshCreatorsBtn"),
  creatorsTableBody: $("creatorsTableBody"),

  // History tab
  indexerHealthBadge: $("indexerHealthBadge"),
  indexerHealthText: $("indexerHealthText"),
  refreshHistoryBtn: $("refreshHistoryBtn"),
  historyFiltersForm: $("historyFiltersForm"),
  filterEventName: $("filterEventName"),
  filterCampaignId: $("filterCampaignId"),
  filterActor: $("filterActor"),
  resetFiltersBtn: $("resetFiltersBtn"),
  historyMetaSummary: $("historyMetaSummary"),
  eventsTableBody: $("eventsTableBody"),
};

// ============================================================================
// Formatting & Safety Helpers
// ============================================================================

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortAddress(address) {
  if (!address || typeof address !== "string") return "—";
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function shortHash(hash) {
  if (!hash || typeof hash !== "string") return "—";
  if (hash.length < 16) return hash;
  return `${hash.slice(0, 10)}...${hash.slice(-6)}`;
}

function formatEth(weiValue, maxDecimals = 4) {
  try {
    const raw = ethers.formatEther(weiValue ?? 0n);
    const num = Number(raw);
    if (!Number.isFinite(num)) return raw;
    if (num === 0) return "0";
    if (num < 0.0001) return "<0.0001";
    return num.toFixed(maxDecimals).replace(/\.?0+$/, "");
  } catch {
    return "0";
  }
}

function formatTokens(amountWei, maxDecimals = 2) {
  try {
    const raw = ethers.formatUnits(amountWei ?? 0n, 18);
    const num = Number(raw);
    if (!Number.isFinite(num)) return raw;
    if (num === 0) return "0";
    return num.toLocaleString("uk-UA", {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDecimals,
    });
  } catch {
    return "0";
  }
}

function formatTimestamp(unixSeconds) {
  const ts = Number(unixSeconds || 0);
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleString("uk-UA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRemainingTime(deadlineSeconds, nowSeconds) {
  const diff = Number(deadlineSeconds) - Number(nowSeconds);
  if (diff <= 0) {
    return { text: "Дедлайн минув", expired: true };
  }
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;

  if (days > 0) return { text: `Залишилось ${days} дн ${hours} год`, expired: false };
  if (hours > 0) return { text: `Залишилось ${hours} год ${mins} хв`, expired: false };
  if (mins > 0) return { text: `Залишилось ${mins} хв ${secs} сек`, expired: false };
  return { text: `Залишилось ${secs} сек`, expired: false };
}

async function copyToClipboard(text, feedbackLabel = "Скопійовано") {
  try {
    await navigator.clipboard.writeText(text);
    showLiveToast(feedbackLabel);
  } catch {
    // Fallback for restricted contexts
    const input = document.createElement("textarea");
    input.value = text;
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    document.body.removeChild(input);
    showLiveToast(feedbackLabel);
  }
}

// ============================================================================
// UI Banners & Feedback
// ============================================================================

function showTxBanner(kind, title, message, txHash = null) {
  dom.txBanner.className = "banner";
  dom.txBanner.classList.remove("hidden");

  if (kind === "pending") {
    dom.txBanner.classList.add("banner-pending");
    dom.txSpinner.classList.remove("hidden");
  } else if (kind === "confirmed") {
    dom.txBanner.classList.add("banner-success");
    dom.txSpinner.classList.add("hidden");
  } else if (kind === "error") {
    dom.txBanner.classList.add("banner-danger");
    dom.txSpinner.classList.add("hidden");
  } else {
    dom.txBanner.classList.add("banner-info");
    dom.txSpinner.classList.add("hidden");
  }

  dom.txBannerTitle.textContent = title;
  dom.txBannerMessage.textContent = message;

  if (txHash) {
    const explorerUrl = getExplorerTxUrl(state.expectedChainId, txHash);
    dom.txBannerMeta.classList.remove("hidden");
    dom.txBannerMeta.innerHTML = `
      <span>Tx: <code class="mono">${escapeHtml(shortHash(txHash))}</code></span>
      <button type="button" class="icon-btn" data-copy="${escapeHtml(txHash)}">Копіювати хеш</button>
      ${
        explorerUrl
          ? `<a href="${escapeHtml(explorerUrl)}" target="_blank" rel="noopener noreferrer">Переглянути в Explorer ↗</a>`
          : ""
      }
    `;
  } else {
    dom.txBannerMeta.classList.add("hidden");
    dom.txBannerMeta.innerHTML = "";
  }
}

function hideTxBanner() {
  dom.txBanner.classList.add("hidden");
}

function showLiveToast(message) {
  dom.liveEventToastText.textContent = message;
  dom.liveEventToast.classList.remove("hidden");
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    dom.liveEventToast.classList.add("hidden");
  }, 4200);
}

function showSetupError(message) {
  dom.setupErrorText.textContent = message;
  dom.setupErrorBanner.classList.remove("hidden");
}

function hideSetupError() {
  dom.setupErrorBanner.classList.add("hidden");
}

// ============================================================================
// Theme & Tab Navigation
// ============================================================================

function initTheme() {
  const saved = localStorage.getItem("crowdfund-theme");
  const initial = saved === "light" ? "light" : "dark";
  applyTheme(initial);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("crowdfund-theme", theme);
  dom.themeToggleBtn.textContent = theme === "dark" ? "Світла тема" : "Темна тема";
}

function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `panel-${tabName}`);
  });

  if (tabName === "history") {
    loadOperationHistory();
  } else if (tabName === "admin") {
    loadCreatorsList();
  }
}

// ============================================================================
// Provider, Contracts & Event Subscriptions
// ============================================================================

function detachContractEventListeners() {
  try {
    state.crowdfundingRead?.removeAllListeners();
    state.creatorRegistryRead?.removeAllListeners();
    state.rewardTokenRead?.removeAllListeners();
  } catch {
    // Ignore cleanup errors
  }
}

function scheduleEventDrivenRefresh(eventName) {
  const label = EVENT_LABELS_UK[eventName] || eventName;
  if (state.eventRefreshTimer) {
    clearTimeout(state.eventRefreshTimer);
  }
  state.eventRefreshTimer = setTimeout(async () => {
    await refreshAllOnChainData();
    await loadOperationHistory();
    showLiveToast(`Оновлено за подією блокчейну: ${label}`);
  }, 400);
}

function attachContractEventListeners() {
  detachContractEventListeners();
  if (!state.crowdfundingRead || !state.creatorRegistryRead) return;

  const cfEvents = [
    "CampaignCreated",
    "ContributionReceived",
    "CampaignFinalized",
    "FundsWithdrawn",
    "RefundClaimed",
    "RewardClaimed",
    "Paused",
    "Unpaused",
  ];

  const crEvents = [
    "CreatorRegistered",
    "CreatorStatusUpdated",
    "CreatorMetadataUpdated",
    "Paused",
    "Unpaused",
  ];

  try {
    for (const evt of cfEvents) {
      state.crowdfundingRead.on(evt, () => scheduleEventDrivenRefresh(evt));
    }
    for (const evt of crEvents) {
      state.creatorRegistryRead.on(evt, () => scheduleEventDrivenRefresh(evt));
    }
  } catch {
    // Some HTTP RPC nodes disable filter subscriptions; manual refresh still works.
  }
}

async function setupReadContracts() {
  if (!state.deployment) return;

  // Prefer MetaMask provider when connected on the expected chain;
  // otherwise use fallback read-only RPC provider so data loads immediately.
  if (state.browserProvider && state.account && !state.isWrongNetwork) {
    state.readProvider = state.browserProvider;
  } else {
    const networkMeta = getNetworkMeta(state.expectedChainId);
    const readRpcUrl =
      import.meta.env.VITE_RPC_URL ||
      (networkMeta.rpcUrls && networkMeta.rpcUrls[0]) ||
      DEFAULT_RPC_URL;
    const rpcProvider = new ethers.JsonRpcProvider(readRpcUrl);
    rpcProvider.pollingInterval = state.expectedChainId === 31337 ? 3500 : 12000;
    state.readProvider = rpcProvider;
  }

  const { CreatorRegistry, RewardToken, Crowdfunding } = state.deployment.contracts;

  state.creatorRegistryRead = new ethers.Contract(
    CreatorRegistry.address,
    CreatorRegistry.abi,
    state.readProvider
  );
  state.rewardTokenRead = new ethers.Contract(
    RewardToken.address,
    RewardToken.abi,
    state.readProvider
  );
  state.crowdfundingRead = new ethers.Contract(
    Crowdfunding.address,
    Crowdfunding.abi,
    state.readProvider
  );

  state.contractInterfaces = [
    new ethers.Interface(Crowdfunding.abi),
    new ethers.Interface(CreatorRegistry.abi),
    new ethers.Interface(RewardToken.abi),
  ];

  attachContractEventListeners();
}

function getWriteContract(name) {
  if (!state.signer || !state.account) {
    throw new Error("Для виконання транзакції спершу підключіть MetaMask.");
  }
  if (state.isWrongNetwork) {
    const expectedMeta = getNetworkMeta(state.expectedChainId);
    throw new Error(
      `Перемкніть мережу в MetaMask на «${expectedMeta.name}» (Chain ID: ${expectedMeta.chainId}).`
    );
  }
  const spec = state.deployment?.contracts?.[name];
  if (!spec) {
    throw new Error(`Конфігурацію контракту ${name} не знайдено.`);
  }
  return new ethers.Contract(spec.address, spec.abi, state.signer);
}

// ============================================================================
// Wallet & Network Management
// ============================================================================

function updateNetworkAndWalletUI() {
  const expectedMeta = getNetworkMeta(state.expectedChainId);

  if (state.account) {
    dom.connectWalletBtn.classList.add("hidden");
    dom.walletConnectedChip.classList.remove("hidden");
    dom.walletAddressShort.textContent = shortAddress(state.account);
    dom.accountBar.classList.remove("hidden");
    dom.readOnlyBanner.classList.add("hidden");
  } else {
    dom.connectWalletBtn.classList.remove("hidden");
    dom.walletConnectedChip.classList.add("hidden");
    dom.accountBar.classList.add("hidden");
    if (state.deployment) {
      dom.readOnlyBanner.classList.remove("hidden");
    }
  }

  if (state.account && state.isWrongNetwork) {
    const currentMeta = getNetworkMeta(state.walletChainId);
    dom.wrongNetworkText.textContent = `У MetaMask обрано «${currentMeta.name}» (Chain ID ${currentMeta.chainId}), але контракти розгорнуто в «${expectedMeta.name}» (Chain ID ${expectedMeta.chainId}).`;
    dom.wrongNetworkBanner.classList.remove("hidden");
    dom.networkBadge.className = "pill pill-warn";
    dom.networkBadgeText.textContent = `Інша мережа (${currentMeta.shortName})`;
  } else {
    dom.wrongNetworkBanner.classList.add("hidden");
    dom.networkBadge.className = "pill pill-ok";
    const modeLabel = state.account ? "" : " (Read-Only)";
    dom.networkBadgeText.textContent = `${expectedMeta.shortName}${modeLabel}`;
  }
}

async function syncWalletState(requestAccess = false) {
  if (!window.ethereum) {
    if (requestAccess) {
      showTxBanner(
        "error",
        "MetaMask не знайдено",
        "Встановіть розширення MetaMask у браузері, щоб підписувати транзакції. Поки що застосунок працює у режимі перегляду (Read-Only)."
      );
    }
    state.account = null;
    state.signer = null;
    state.browserProvider = null;
    state.isWrongNetwork = false;
    updateNetworkAndWalletUI();
    return;
  }

  try {
    const method = requestAccess ? "eth_requestAccounts" : "eth_accounts";
    const accounts = await window.ethereum.request({ method });

    if (!accounts || accounts.length === 0) {
      state.account = null;
      state.signer = null;
      state.browserProvider = null;
      state.isWrongNetwork = false;
      updateNetworkAndWalletUI();
      await setupReadContracts();
      await refreshAllOnChainData();
      return;
    }

    state.browserProvider = new ethers.BrowserProvider(window.ethereum);
    const network = await state.browserProvider.getNetwork();
    state.walletChainId = Number(network.chainId);
    state.isWrongNetwork = state.walletChainId !== state.expectedChainId;
    state.account = ethers.getAddress(accounts[0]);
    state.signer = state.isWrongNetwork
      ? null
      : await state.browserProvider.getSigner();

    bindMetaMaskListeners();
    updateNetworkAndWalletUI();
    await setupReadContracts();
    await refreshAllOnChainData();
  } catch (err) {
    if (requestAccess) {
      showTxBanner(
        "error",
        "Помилка підключення гаманця",
        decodeError(err, state.contractInterfaces)
      );
    }
  }
}

function bindMetaMaskListeners() {
  if (state.metamaskBound || !window.ethereum?.on) return;
  state.metamaskBound = true;

  window.ethereum.on("accountsChanged", async (accounts) => {
    if (!accounts || accounts.length === 0) {
      state.account = null;
      state.signer = null;
      state.isWrongNetwork = false;
      updateNetworkAndWalletUI();
      await setupReadContracts();
      await refreshAllOnChainData();
      showLiveToast("Гаманець відключено (режим Read-Only)");
      return;
    }
    await syncWalletState(false);
    showLiveToast(`Активний акаунт змінено: ${shortAddress(accounts[0])}`);
  });

  window.ethereum.on("chainChanged", async () => {
    await syncWalletState(false);
    showLiveToast("Мережу в MetaMask змінено");
  });
}

async function switchToExpectedNetwork() {
  if (!window.ethereum) {
    showTxBanner("error", "MetaMask не знайдено", "Встановіть MetaMask для перемикання мережі.");
    return;
  }

  const targetMeta = getNetworkMeta(state.expectedChainId);

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetMeta.chainIdHex }],
    });
    await syncWalletState(false);
  } catch (err) {
    const code = err?.code ?? err?.data?.originalError?.code;
    // Chain not added in MetaMask -> add it automatically (especially for Hardhat 31337)
    if (code === 4902 && targetMeta.rpcUrls.length > 0) {
      try {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: targetMeta.chainIdHex,
              chainName: targetMeta.name,
              rpcUrls: targetMeta.rpcUrls,
              nativeCurrency: targetMeta.nativeCurrency,
              blockExplorerUrls: targetMeta.blockExplorerUrl
                ? [targetMeta.blockExplorerUrl]
                : undefined,
            },
          ],
        });
        await syncWalletState(false);
        return;
      } catch (addErr) {
        showTxBanner(
          "error",
          "Не вдалося додати мережу",
          decodeError(addErr, state.contractInterfaces)
        );
        return;
      }
    }
    showTxBanner(
      "error",
      "Не вдалося перемкнути мережу",
      decodeError(err, state.contractInterfaces)
    );
  }
}

// ============================================================================
// Rendering: Contracts Info, Account Roles, Overview Stats
// ============================================================================

function renderContractsDrawer() {
  if (!state.deployment) return;
  const { network, chainId, deployBlock, contracts } = state.deployment;
  dom.contractsSummaryHint.textContent = `${network} (chainId ${chainId}, block #${deployBlock ?? 0})`;

  const entries = [
    { key: "Crowdfunding", label: "Crowdfunding (Головний)" },
    { key: "CreatorRegistry", label: "CreatorRegistry (Автори)" },
    { key: "RewardToken", label: "RewardToken (ERC-20 CFR)" },
  ];

  dom.contractsInfoGrid.innerHTML = entries
    .map(({ key, label }) => {
      const addr = contracts[key]?.address || "";
      const explorerUrl = getExplorerAddressUrl(chainId, addr);
      return `
        <div class="contract-item">
          <div class="contract-item-head">
            <span>${escapeHtml(label)}</span>
            <button type="button" class="icon-btn" data-copy="${escapeHtml(addr)}">Копіювати</button>
          </div>
          <div class="contract-address mono">${escapeHtml(addr)}</div>
          ${
            explorerUrl
              ? `<a href="${escapeHtml(explorerUrl)}" target="_blank" rel="noopener noreferrer" class="small-text">Відкрити в Explorer ↗</a>`
              : ""
          }
        </div>
      `;
    })
    .join("");
}

function renderAccountMetricsAndRoles() {
  if (!state.account) return;

  dom.ethBalance.textContent = `${formatEth(state.ethBalance, 4)} ETH`;
  dom.cfrBalance.textContent = `${formatTokens(state.cfrBalance, 2)} ${state.tokenSymbol}`;

  const badges = [];
  if (state.roles.isAdmin) {
    badges.push('<span class="badge badge-admin">Адміністратор</span>');
  }
  if (state.roles.isPauser && !state.roles.isAdmin) {
    badges.push('<span class="badge badge-admin">Оператор паузи</span>');
  }
  if (state.roles.isActiveCreator) {
    badges.push('<span class="badge badge-creator">Активний автор</span>');
  }
  badges.push('<span class="badge badge-neutral">Вкладник</span>');
  dom.roleBadges.innerHTML = badges.join("");

  // Update contextual role notices in Create & Admin tabs
  if (state.roles.isActiveCreator) {
    dom.creatorRoleNotice.className = "banner banner-success mb-16";
    dom.creatorRoleNoticeText.textContent =
      "Ваш акаунт має статус активного автора (CREATOR_ROLE). Ви можете завантажити метадані в IPFS і створити нову кампанію.";
  } else {
    dom.creatorRoleNotice.className = "banner banner-warning mb-16";
    dom.creatorRoleNoticeText.textContent =
      "Поточний акаунт не є активним автором. Зареєструйте його через вкладку «Адміністрування» або спробуйте створити кампанію, щоб перевірити блокування NotActiveCreator.";
  }

  if (state.roles.isAdmin || state.roles.isPauser) {
    dom.adminRoleNotice.className = "banner banner-success mb-16";
    dom.adminRoleNoticeText.textContent =
      "Ви підключені з правами адміністратора / оператора паузи. Усі дії керування доступні.";
  } else {
    dom.adminRoleNotice.className = "banner banner-warning mb-16";
    dom.adminRoleNoticeText.textContent =
      "Поточний акаунт не має ролі адміністратора. Спроба виконати адміністративну дію поверне декодовану помилку AccessControlUnauthorizedAccount.";
  }
}

function renderOverviewStats() {
  const netMeta = getNetworkMeta(state.expectedChainId);

  dom.statCampaigns.textContent = String(state.totalCampaigns);
  dom.campaignsTabCount.textContent = String(state.totalCampaigns);
  dom.statCreators.textContent = String(state.totalCreators);
  dom.statRewardRate.textContent = `${state.rewardRate.toString()} ${state.tokenSymbol}`;
  dom.statNetworkLabel.textContent = `${netMeta.name} (${netMeta.chainId})`;

  if (state.cfPaused) {
    dom.statContractStatus.textContent = "На паузі";
    dom.statContractStatus.style.color = "var(--danger)";
    dom.pausedBanner.classList.remove("hidden");
  } else {
    dom.statContractStatus.textContent = "Активний";
    dom.statContractStatus.style.color = "var(--success)";
    dom.pausedBanner.classList.add("hidden");
  }

  // Pause buttons inside Admin panel
  dom.cfPauseStatus.textContent = state.cfPaused
    ? "Стан: НА ПАУЗІ (операції заблоковано)"
    : "Стан: Активний (приймає транзакції)";
  dom.cfPauseStatus.style.color = state.cfPaused ? "var(--danger)" : "var(--success)";
  dom.toggleCfPauseBtn.textContent = state.cfPaused ? "Відновити роботу" : "Поставити на паузу";
  dom.toggleCfPauseBtn.className = state.cfPaused
    ? "btn btn-success btn-sm"
    : "btn btn-warning btn-sm";

  dom.crPauseStatus.textContent = state.crPaused
    ? "Стан: НА ПАУЗІ (реєстрацію заблоковано)"
    : "Стан: Активний";
  dom.crPauseStatus.style.color = state.crPaused ? "var(--danger)" : "var(--success)";
  dom.toggleCrPauseBtn.textContent = state.crPaused ? "Відновити роботу" : "Поставити на паузу";
  dom.toggleCrPauseBtn.className = state.crPaused
    ? "btn btn-success btn-sm"
    : "btn btn-secondary btn-sm";

  dom.deadlineHint.textContent = `Актуальний час блокчейну: ${formatTimestamp(state.chainTimestamp)}. Дедлайн має бути пізніше.`;
}

// ============================================================================
// Data Loading: On-Chain State, Paginated Campaigns, Creators
// ============================================================================

async function refreshAllOnChainData() {
  if (!state.crowdfundingRead || !state.creatorRegistryRead || !state.rewardTokenRead) {
    return;
  }

  try {
    const [latestBlock, cfPaused, crPaused, campaignCount, creatorCount, rewardRate, symbol] =
      await Promise.all([
        state.readProvider.getBlock("latest").catch(() => null),
        state.crowdfundingRead.paused(),
        state.creatorRegistryRead.paused(),
        state.crowdfundingRead.campaignCount(),
        state.creatorRegistryRead.creatorCount(),
        state.crowdfundingRead.rewardRate().catch(() => BigInt(state.deployment?.rewardRate || 100)),
        state.rewardTokenRead.symbol().catch(() => "CFR"),
      ]);

    if (latestBlock?.timestamp) {
      state.chainTimestamp = Number(latestBlock.timestamp);
    } else {
      state.chainTimestamp = Math.floor(Date.now() / 1000);
    }

    state.cfPaused = Boolean(cfPaused);
    state.crPaused = Boolean(crPaused);
    state.totalCampaigns = Number(campaignCount);
    state.totalCreators = Number(creatorCount);
    state.rewardRate = BigInt(rewardRate);
    state.tokenSymbol = symbol || "CFR";

    if (state.account) {
      const [ethBal, cfrBal, isAdminCf, isAdminCr, isPauserCf, isActiveCreator] =
        await Promise.all([
          state.readProvider.getBalance(state.account).catch(() => 0n),
          state.rewardTokenRead.balanceOf(state.account).catch(() => 0n),
          state.crowdfundingRead.hasRole(ethers.ZeroHash, state.account).catch(() => false),
          state.creatorRegistryRead.hasRole(ethers.ZeroHash, state.account).catch(() => false),
          state.crowdfundingRead
            .hasRole(ethers.id("PAUSER_ROLE"), state.account)
            .catch(() => false),
          state.creatorRegistryRead.isActiveCreator(state.account).catch(() => false),
        ]);

      state.ethBalance = ethBal;
      state.cfrBalance = cfrBal;
      state.roles = {
        isAdmin: Boolean(isAdminCf || isAdminCr),
        isPauser: Boolean(isPauserCf),
        isActiveCreator: Boolean(isActiveCreator),
      };
      renderAccountMetricsAndRoles();
    }

    renderOverviewStats();
    await Promise.all([loadCampaignsPage(state.currentPage), loadCreatorsList()]);
    hideSetupError();
  } catch (err) {
    showSetupError(decodeError(err, state.contractInterfaces));
  }
}

async function loadCampaignsPage(pageIndex = 0) {
  if (!state.crowdfundingRead) return;

  const totalPages = Math.max(1, Math.ceil(state.totalCampaigns / CAMPAIGNS_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(pageIndex, totalPages - 1));
  state.currentPage = safePage;

  const offset = safePage * CAMPAIGNS_PAGE_SIZE;

  try {
    const [items, total] = await state.crowdfundingRead.getCampaigns(offset, CAMPAIGNS_PAGE_SIZE);
    state.totalCampaigns = Number(total);

    const updatedTotalPages = Math.max(1, Math.ceil(state.totalCampaigns / CAMPAIGNS_PAGE_SIZE));
    const pageText = `Сторінка ${safePage + 1} з ${updatedTotalPages} (усього: ${state.totalCampaigns})`;
    dom.paginationInfo.textContent = pageText;
    dom.paginationInfoBottom.textContent = pageText;

    const disablePrev = safePage <= 0;
    const disableNext = safePage + 1 >= updatedTotalPages;
    dom.prevPageBtn.disabled = disablePrev;
    dom.prevPageBtnBottom.disabled = disablePrev;
    dom.nextPageBtn.disabled = disableNext;
    dom.nextPageBtnBottom.disabled = disableNext;
    dom.campaignsFooterPagination.classList.toggle("hidden", updatedTotalPages <= 1);

    // Enrich each campaign with IPFS metadata & current user's contribution/reward status
    const enriched = await Promise.all(
      items.map(async (raw) => {
        const id = Number(raw.id);
        const [metadata, myContribution, myRewardClaimed] = await Promise.all([
          fetchIpfsMetadata(raw.metadataCid),
          state.account
            ? state.crowdfundingRead.getContribution(id, state.account).catch(() => 0n)
            : Promise.resolve(0n),
          state.account
            ? state.crowdfundingRead.hasClaimedReward(id, state.account).catch(() => false)
            : Promise.resolve(false),
        ]);

        return {
          id,
          creator: raw.creator,
          goal: BigInt(raw.goal),
          deadline: Number(raw.deadline),
          totalRaised: BigInt(raw.totalRaised),
          contributorCount: Number(raw.contributorCount),
          stateNum: Number(raw.state),
          metadataCid: raw.metadataCid,
          metadata,
          myContribution: BigInt(myContribution),
          myRewardClaimed: Boolean(myRewardClaimed),
        };
      })
    );

    state.campaigns = enriched;
    renderCampaignsGrid();
  } catch (err) {
    dom.campaignsGrid.innerHTML = `
      <div class="empty-state card">
        <p>${escapeHtml(decodeError(err, state.contractInterfaces))}</p>
      </div>
    `;
  }
}

function renderCampaignsGrid() {
  if (!state.campaigns.length) {
    dom.campaignsGrid.innerHTML = `
      <div class="empty-state card">
        <h3>Кампаній поки що немає</h3>
        <p class="mt-16">
          Зареєструйте автора у вкладці «Адміністрування» та створіть першу кампанію з метаданими в IPFS.
        </p>
      </div>
    `;
    return;
  }

  // Preserve user-typed contribution amounts across event-driven re-renders
  const savedAmounts = new Map();
  dom.campaignsGrid.querySelectorAll("[data-contribute-input]").forEach((input) => {
    const cid = input.getAttribute("data-contribute-input");
    if (cid && input.value) {
      savedAmounts.set(cid, input.value);
    }
  });

  dom.campaignsGrid.innerHTML = state.campaigns.map(renderCampaignCard).join("");

  savedAmounts.forEach((val, cid) => {
    const input = dom.campaignsGrid.querySelector(`[data-contribute-input="${cid}"]`);
    if (input) {
      input.value = val;
    }
  });
}

function renderCampaignCard(c) {
  const stateInfo = CAMPAIGN_STATES[c.stateNum] || CAMPAIGN_STATES[0];
  const progressPct =
    c.goal > 0n ? Number((c.totalRaised * 10000n) / c.goal) / 100 : 0;
  const barWidth = Math.min(100, Math.max(0, progressPct));
  const remaining = formatRemainingTime(c.deadline, state.chainTimestamp);

  const title = c.metadata?.title || `Кампанія #${c.id}`;
  const description =
    c.metadata?.description ||
    "Метадані IPFS недоступні локально — перевірте запуск шлюзу індексатора (npm run indexer).";
  const category = c.metadata?.category || "Загальне";
  const cidUrl = getIpfsGatewayUrl(c.metadataCid);

  const isCreator =
    state.account && state.account.toLowerCase() === c.creator.toLowerCase();
  const hasContribution = c.myContribution > 0n;
  const expectedRewardWei = c.myContribution * state.rewardRate;

  let progressClass = "";
  if (c.stateNum === 1 || c.stateNum === 3 || progressPct >= 100) {
    progressClass = "is-success";
  } else if (c.stateNum === 2) {
    progressClass = "is-failed";
  }

  // Contextual action controls
  let actionsHtml = "";

  if (c.stateNum === 0) {
    // Active campaign
    if (!remaining.expired) {
      actionsHtml = `
        <div class="contribute-row">
          <input
            type="number"
            min="0.0001"
            step="0.01"
            value="0.1"
            placeholder="Сума ETH"
            data-contribute-input="${c.id}"
            aria-label="Сума внеску в ETH для кампанії #${c.id}"
          />
          <button
            type="button"
            class="btn btn-primary btn-sm"
            data-action="contribute"
            data-campaign-id="${c.id}"
          >
            Внести ETH
          </button>
        </div>
        <div class="action-buttons-row">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="finalize"
            data-campaign-id="${c.id}"
            title="До дедлайну поверне декодовану помилку CampaignStillActive"
          >
            Фіналізувати
          </button>
          <button
            type="button"
            class="link-btn"
            data-action="view-history"
            data-campaign-id="${c.id}"
          >
            Історія кампанії →
          </button>
        </div>
      `;
    } else {
      actionsHtml = `
        <div class="action-buttons-row">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            data-action="finalize"
            data-campaign-id="${c.id}"
          >
            Фіналізувати кампанію
          </button>
          <button
            type="button"
            class="link-btn"
            data-action="view-history"
            data-campaign-id="${c.id}"
          >
            Історія кампанії →
          </button>
        </div>
      `;
    }
  } else if (c.stateNum === 1) {
    // Successful
    const buttons = [];
    if (isCreator) {
      buttons.push(`
        <button
          type="button"
          class="btn btn-success btn-sm"
          data-action="withdraw"
          data-campaign-id="${c.id}"
        >
          Вивести кошти (${escapeHtml(formatEth(c.totalRaised, 4))} ETH)
        </button>
      `);
    }
    if (hasContribution && !c.myRewardClaimed) {
      buttons.push(`
        <button
          type="button"
          class="btn btn-primary btn-sm"
          data-action="claim-reward"
          data-campaign-id="${c.id}"
        >
          Отримати ${escapeHtml(formatTokens(expectedRewardWei, 2))} ${escapeHtml(state.tokenSymbol)}
        </button>
      `);
    } else if (hasContribution && c.myRewardClaimed) {
      buttons.push('<span class="badge badge-successful">Винагороду CFR отримано ✓</span>');
    }
    if (!buttons.length) {
      buttons.push(
        `<span class="muted small-text">${
          state.account
            ? "Очікує виведення коштів автором або отримання винагород вкладниками."
            : "Підключіть MetaMask для виведення коштів або отримання CFR."
        }</span>`
      );
    }
    actionsHtml = `
      <div class="action-buttons-row">
        <div class="btn-group">${buttons.join("")}</div>
        <button
          type="button"
          class="link-btn"
          data-action="view-history"
          data-campaign-id="${c.id}"
        >
          Історія →
        </button>
      </div>
    `;
  } else if (c.stateNum === 3) {
    // PaidOut
    const buttons = [];
    if (hasContribution && !c.myRewardClaimed) {
      buttons.push(`
        <button
          type="button"
          class="btn btn-primary btn-sm"
          data-action="claim-reward"
          data-campaign-id="${c.id}"
        >
          Отримати ${escapeHtml(formatTokens(expectedRewardWei, 2))} ${escapeHtml(state.tokenSymbol)}
        </button>
      `);
    } else if (hasContribution && c.myRewardClaimed) {
      buttons.push('<span class="badge badge-successful">Винагороду CFR отримано ✓</span>');
    } else {
      buttons.push('<span class="badge badge-paidout">Кошти виплачено автору</span>');
    }
    actionsHtml = `
      <div class="action-buttons-row">
        <div class="btn-group">${buttons.join("")}</div>
        <button
          type="button"
          class="link-btn"
          data-action="view-history"
          data-campaign-id="${c.id}"
        >
          Історія →
        </button>
      </div>
    `;
  } else if (c.stateNum === 2) {
    // Failed
    const buttons = [];
    if (hasContribution) {
      buttons.push(`
        <button
          type="button"
          class="btn btn-warning btn-sm"
          data-action="claim-refund"
          data-campaign-id="${c.id}"
        >
          Повернути внесок (${escapeHtml(formatEth(c.myContribution, 4))} ETH)
        </button>
      `);
    } else {
      buttons.push(
        `<span class="muted small-text">${
          state.account
            ? "Немає активного внеску для повернення."
            : "Підключіть MetaMask для повернення внеску."
        }</span>`
      );
    }
    actionsHtml = `
      <div class="action-buttons-row">
        <div class="btn-group">${buttons.join("")}</div>
        <button
          type="button"
          class="link-btn"
          data-action="view-history"
          data-campaign-id="${c.id}"
        >
          Історія →
        </button>
      </div>
    `;
  }

  const userBoxHtml = state.account
    ? `
      <div class="user-contribution-box">
        <span>Ваш внесок: <strong class="mono">${escapeHtml(formatEth(c.myContribution, 4))} ETH</strong></span>
        ${
          hasContribution
            ? `<span>Винагорода: <strong class="mono">${
                c.myRewardClaimed
                  ? "Отримано ✓"
                  : `~${escapeHtml(formatTokens(expectedRewardWei, 2))} ${escapeHtml(state.tokenSymbol)}`
              }</strong></span>`
            : isCreator
              ? '<span class="badge badge-creator">Ви — автор</span>'
              : '<span class="muted">Ви ще не підтримали</span>'
        }
      </div>
    `
    : "";

  return `
    <article class="card campaign-card">
      <div class="campaign-top">
        <div class="campaign-title-wrap">
          <div class="campaign-id-row">
            <span class="campaign-id mono">#${c.id}</span>
            <span class="badge badge-neutral">${escapeHtml(category)}</span>
          </div>
          <h3 class="campaign-title">${escapeHtml(title)}</h3>
        </div>
        <span class="badge ${stateInfo.badgeClass}">${escapeHtml(stateInfo.label)}</span>
      </div>

      <p class="campaign-desc">${escapeHtml(description)}</p>

      <div class="cid-bar">
        <div class="cid-left">
          <span class="badge badge-ipfs">IPFS</span>
          <span class="cid-value mono" title="${escapeHtml(c.metadataCid)}">${escapeHtml(c.metadataCid)}</span>
        </div>
        <div class="cid-actions">
          <button type="button" class="icon-btn" data-copy="${escapeHtml(c.metadataCid)}">CID</button>
          <a href="${escapeHtml(cidUrl)}" target="_blank" rel="noopener noreferrer" class="icon-btn">JSON ↗</a>
        </div>
      </div>

      <div class="progress-block">
        <div class="progress-header">
          <span class="progress-amounts">
            <strong class="mono">${escapeHtml(formatEth(c.totalRaised, 4))} ETH</strong>
            <span class="muted"> з ${escapeHtml(formatEth(c.goal, 4))} ETH</span>
          </span>
          <strong class="mono">${progressPct.toFixed(1)}%</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${progressClass}" style="width: ${barWidth}%"></div>
        </div>
      </div>

      <div class="campaign-meta-grid">
        <div class="meta-cell">
          <span>Автор</span>
          <strong class="mono" title="${escapeHtml(c.creator)}">${escapeHtml(shortAddress(c.creator))}</strong>
        </div>
        <div class="meta-cell">
          <span>Вкладників</span>
          <strong>${c.contributorCount}</strong>
        </div>
        <div class="meta-cell">
          <span>Дедлайн</span>
          <strong>${escapeHtml(formatTimestamp(c.deadline))}</strong>
        </div>
        <div class="meta-cell">
          <span>Статус часу</span>
          <strong style="color: ${remaining.expired ? "var(--warning)" : "var(--success)"}">
            ${escapeHtml(remaining.text)}
          </strong>
        </div>
      </div>

      ${userBoxHtml}

      <div class="campaign-actions">
        ${actionsHtml}
      </div>
    </article>
  `;
}

async function loadCreatorsList() {
  if (!state.creatorRegistryRead) return;

  try {
    const [items, total] = await state.creatorRegistryRead.getCreators(0, CREATORS_PAGE_SIZE);
    state.totalCreators = Number(total);
    state.creators = items;

    if (!items.length) {
      dom.creatorsTableBody.innerHTML = `
        <tr>
          <td colspan="6" class="table-empty">Зареєстрованих авторів поки що немає.</td>
        </tr>
      `;
      return;
    }

    dom.creatorsTableBody.innerHTML = items
      .map((creator) => {
        const cidUrl = getIpfsGatewayUrl(creator.metadataCid);
        const active = Boolean(creator.active);
        return `
          <tr>
            <td><strong>${escapeHtml(creator.name)}</strong></td>
            <td>
              <span class="mono" title="${escapeHtml(creator.account)}">${escapeHtml(shortAddress(creator.account))}</span>
              <button type="button" class="icon-btn" data-copy="${escapeHtml(creator.account)}">Копіювати</button>
            </td>
            <td>
              <a href="${escapeHtml(cidUrl)}" target="_blank" rel="noopener noreferrer" class="mono small-text" title="${escapeHtml(creator.metadataCid)}">
                ${escapeHtml(shortHash(creator.metadataCid))} ↗
              </a>
            </td>
            <td>${escapeHtml(formatTimestamp(creator.registeredAt))}</td>
            <td>
              <span class="badge ${active ? "badge-successful" : "badge-failed"}">
                ${active ? "Активний" : "Деактивований"}
              </span>
            </td>
            <td>
              <button
                type="button"
                class="btn ${active ? "btn-warning" : "btn-success"} btn-sm"
                data-action="toggle-creator"
                data-creator-address="${escapeHtml(creator.account)}"
                data-next-status="${active ? "false" : "true"}"
              >
                ${active ? "Деактивувати" : "Активувати"}
              </button>
            </td>
          </tr>
        `;
      })
      .join("");
  } catch (err) {
    dom.creatorsTableBody.innerHTML = `
      <tr>
        <td colspan="6" class="table-empty">${escapeHtml(decodeError(err, state.contractInterfaces))}</td>
      </tr>
    `;
  }
}

// ============================================================================
// Event Indexer & Operation History Panel
// ============================================================================

function formatEventDetails(evt) {
  const args = evt.args || {};
  switch (evt.eventName) {
    case "CampaignCreated":
      return `Ціль: ${formatEth(args.goal || 0, 4)} ETH • CID: ${shortHash(args.metadataCid || "")}`;
    case "ContributionReceived":
      return `Внесок: ${formatEth(args.amount || 0, 4)} ETH (зібрано: ${formatEth(args.totalRaised || 0, 4)} ETH)`;
    case "CampaignFinalized": {
      const st = CAMPAIGN_STATES[Number(args.newState)]?.label || String(args.newState ?? "");
      return `Результат: ${st} (${formatEth(args.totalRaised || 0, 4)} / ${formatEth(args.goal || 0, 4)} ETH)`;
    }
    case "FundsWithdrawn":
      return `Виведено автору: ${formatEth(args.amount || 0, 4)} ETH`;
    case "RefundClaimed":
      return `Повернено вкладнику: ${formatEth(args.amount || 0, 4)} ETH`;
    case "RewardClaimed":
      return `Винагорода: ${formatTokens(args.rewardAmount || 0, 2)} ${state.tokenSymbol}`;
    case "RewardsMinted":
      return `Викарбувано: ${formatTokens(args.amount || 0, 2)} ${state.tokenSymbol}`;
    case "CreatorRegistered":
      return `Автор «${args.name || "—"}» • CID: ${shortHash(args.metadataCid || "")}`;
    case "CreatorStatusUpdated":
      return `Новий статус: ${args.active ? "Активний" : "Деактивований"}`;
    case "CreatorMetadataUpdated":
      return `Новий CID: ${shortHash(args.metadataCid || "")}`;
    case "Paused":
      return `Контракт ${evt.contractName} поставлено на паузу`;
    case "Unpaused":
      return `Роботу контракту ${evt.contractName} відновлено`;
    default: {
      const entries = Object.entries(args)
        .slice(0, 3)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(", ");
      return entries || "—";
    }
  }
}

async function loadOperationHistory() {
  // 1. Check Indexer Health
  try {
    const health = await fetchIndexerHealth();
    dom.indexerHealthBadge.className = "pill pill-ok";
    const syncedBlock = health.lastSyncedBlock ?? health.syncedBlock ?? "—";
    const ipfsSuffix = health.ipfsMode
      ? ` • IPFS: ${health.ipfsMode} (${health.ipfsIsReal ? "мережа" : "офлайн CIDv1"})`
      : "";
    dom.indexerHealthText.textContent = `Індексатор активний (блок #${syncedBlock}${ipfsSuffix})`;
  } catch {
    dom.indexerHealthBadge.className = "pill pill-error";
    dom.indexerHealthText.textContent = `Індексатор офлайн (${INDEXER_URL})`;
  }

  // 2. Fetch Events
  try {
    const result = await fetchIndexedEvents({
      ...state.historyFilters,
      limit: 100,
    });

    const events = Array.isArray(result.events) ? result.events : [];
    const total = Number(result.totalIndexed ?? result.total ?? events.length);
    dom.historyTabCount.textContent = String(total);
    dom.historyMetaSummary.textContent = `Показано ${events.length} із ${total} індексованих подій • Останній синхронізований блок: #${result.lastSyncedBlock ?? "—"}`;

    if (!events.length) {
      dom.eventsTableBody.innerHTML = `
        <tr>
          <td colspan="6" class="table-empty">Подій за обраними фільтрами не знайдено.</td>
        </tr>
      `;
      return;
    }

    dom.eventsTableBody.innerHTML = events
      .map((evt) => {
        const ukLabel = EVENT_LABELS_UK[evt.eventName] || evt.eventName;
        const explorerTx = getExplorerTxUrl(state.expectedChainId, evt.transactionHash);
        const campaignBadge =
          evt.campaignId !== null && evt.campaignId !== undefined && evt.campaignId !== ""
            ? `<span class="badge badge-neutral mono">#${escapeHtml(evt.campaignId)}</span>`
            : `<span class="muted">—</span>`;

        return `
          <tr>
            <td>
              <div class="mono"><strong>#${escapeHtml(evt.blockNumber)}</strong></div>
              <div class="muted small-text">${escapeHtml(formatTimestamp(evt.blockTimestamp ?? evt.timestamp))}</div>
            </td>
            <td>
              <div><strong>${escapeHtml(ukLabel)}</strong></div>
              <div class="muted small-text mono">${escapeHtml(evt.contractName)}.${escapeHtml(evt.eventName)}</div>
            </td>
            <td>${campaignBadge}</td>
            <td>
              ${
                evt.actor
                  ? `<span class="mono" title="${escapeHtml(evt.actor)}">${escapeHtml(shortAddress(evt.actor))}</span>`
                  : '<span class="muted">—</span>'
              }
            </td>
            <td>${escapeHtml(formatEventDetails(evt))}</td>
            <td>
              <div class="cid-actions">
                <code class="mono">${escapeHtml(shortHash(evt.transactionHash))}</code>
                <button type="button" class="icon-btn" data-copy="${escapeHtml(evt.transactionHash)}">Коп.</button>
                ${
                  explorerTx
                    ? `<a href="${escapeHtml(explorerTx)}" target="_blank" rel="noopener noreferrer" class="icon-btn">↗</a>`
                    : ""
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  } catch (err) {
    dom.historyMetaSummary.textContent =
      "Не вдалося отримати дані від індексатора подій.";
    dom.eventsTableBody.innerHTML = `
      <tr>
        <td colspan="6" class="table-empty">
          ${escapeHtml(decodeError(err, state.contractInterfaces))}
        </td>
      </tr>
    `;
  }
}

// ============================================================================
// Unified Transaction Runner
// ============================================================================

async function runTransaction(actionLabel, sendFn, onSuccess = null) {
  if (state.isBusy) {
    showTxBanner(
      "info",
      "Інша транзакція виконується",
      "Дочекайтеся завершення поточної транзакції перед відправкою наступної."
    );
    return false;
  }

  state.isBusy = true;
  showTxBanner("pending", actionLabel, "Очікує підпису в MetaMask...");

  try {
    const tx = await sendFn();
    showTxBanner(
      "pending",
      actionLabel,
      "Транзакцію надіслано в мережу. Очікування підтвердження блоку...",
      tx.hash
    );

    const receipt = await tx.wait();
    showTxBanner(
      "confirmed",
      "Підтверджено",
      `${actionLabel} успішно виконано (блок #${receipt.blockNumber}).`,
      receipt.hash || tx.hash
    );

    if (onSuccess) {
      await onSuccess(receipt);
    }

    await refreshAllOnChainData();
    // Allow indexer a short beat to pick up the freshly mined block
    setTimeout(() => {
      loadOperationHistory();
    }, 800);

    return true;
  } catch (err) {
    showTxBanner("error", "Помилка транзакції", decodeError(err, state.contractInterfaces));
    return false;
  } finally {
    state.isBusy = false;
  }
}

// ============================================================================
// User Workflows: Creator, Backer, Admin
// ============================================================================

async function handleCreateCampaignSubmit(event) {
  event.preventDefault();

  const title = dom.campaignTitle.value.trim();
  const category = dom.campaignCategory.value.trim();
  const description = dom.campaignDescription.value.trim();
  const goalStr = dom.campaignGoal.value.trim();

  if (!title || !description) {
    showTxBanner("error", "Перевірте форму", "Заповніть назву та опис кампанії.");
    return;
  }

  let goalWei;
  try {
    goalWei = ethers.parseEther(goalStr);
    if (goalWei <= 0n) throw new Error();
  } catch {
    showTxBanner("error", "Некоректна ціль збору", "Вкажіть коректну цільову суму більше 0 ETH.");
    return;
  }

  const deadlineMode =
    document.querySelector('input[name="deadlineMode"]:checked')?.value || "duration";

  // Refresh latest block timestamp right before computing deadline
  try {
    const latestBlock = await state.readProvider?.getBlock("latest");
    if (latestBlock?.timestamp) {
      state.chainTimestamp = Number(latestBlock.timestamp);
    }
  } catch {
    // Use cached timestamp
  }

  let deadlineTs = 0;
  if (deadlineMode === "duration") {
    const durationVal = Number(dom.campaignDurationValue.value);
    const unitSeconds = Number(dom.campaignDurationUnit.value);
    if (!Number.isFinite(durationVal) || durationVal <= 0) {
      showTxBanner("error", "Некоректний дедлайн", "Вкажіть тривалість кампанії більше нуля.");
      return;
    }
    deadlineTs = Math.floor(state.chainTimestamp + durationVal * unitSeconds);
  } else {
    const dtStr = dom.campaignDeadlineDatetime.value;
    if (!dtStr) {
      showTxBanner("error", "Некоректний дедлайн", "Оберіть дату та час завершення кампанії.");
      return;
    }
    deadlineTs = Math.floor(new Date(dtStr).getTime() / 1000);
    if (!Number.isFinite(deadlineTs) || deadlineTs <= state.chainTimestamp) {
      showTxBanner(
        "error",
        "Некоректний дедлайн",
        "Обрана дата завершення повинна бути пізніше поточного часу блокчейну."
      );
      return;
    }
  }

  // Verify wallet & network before uploading metadata to IPFS
  try {
    getWriteContract("Crowdfunding");
  } catch (err) {
    showTxBanner("error", "Підключіть гаманець", decodeError(err, state.contractInterfaces));
    return;
  }

  // Step 1: Upload campaign metadata to IPFS to obtain CIDv1
  dom.createCampaignBtn.disabled = true;
  showTxBanner("pending", "Завантаження в IPFS", "Зберігаємо JSON-метадані кампанії в IPFS...");

  let ipfsResult;
  try {
    ipfsResult = await uploadMetadataToIpfs({ title, description, category });
    dom.ipfsPreviewCid.textContent = ipfsResult.cid;
    dom.ipfsPreviewLink.href = getIpfsGatewayUrl(ipfsResult.cid);
    dom.ipfsPreviewBox.classList.remove("hidden");
  } catch (err) {
    dom.createCampaignBtn.disabled = false;
    showTxBanner("error", "Помилка IPFS", decodeError(err, state.contractInterfaces));
    return;
  }

  // Step 2: Send createCampaign transaction storing only metadataCid on-chain
  const ok = await runTransaction(
    "Створення кампанії",
    () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.createCampaign(goalWei, BigInt(deadlineTs), ipfsResult.cid);
    },
    () => {
      dom.createCampaignForm.reset();
      dom.campaignDurationValue.value = "60";
      dom.campaignDurationUnit.value = "60";
      state.currentPage = 0;
      switchTab("campaigns");
    }
  );

  dom.createCampaignBtn.disabled = false;
  if (!ok) {
    // Keep CID preview visible so user sees metadata was uploaded cleanly
    dom.ipfsPreviewBox.classList.remove("hidden");
  }
}

async function handleRegisterCreatorSubmit(event) {
  event.preventDefault();

  const rawAddress = dom.creatorAddress.value.trim();
  const name = dom.creatorName.value.trim();
  const bio = dom.creatorBio.value.trim();

  if (!ethers.isAddress(rawAddress)) {
    showTxBanner(
      "error",
      "Некоректна адреса",
      "Введіть дійсну Ethereum-адресу формату 0x..."
    );
    return;
  }
  if (!name) {
    showTxBanner("error", "Порожнє ім'я", "Введіть ім'я або назву автора кампаній.");
    return;
  }

  try {
    getWriteContract("CreatorRegistry");
  } catch (err) {
    showTxBanner("error", "Підключіть гаманець", decodeError(err, state.contractInterfaces));
    return;
  }

  dom.registerCreatorBtn.disabled = true;
  showTxBanner("pending", "Підготовка профілю IPFS", "Створюємо IPFS CID для профілю автора...");

  let cid;
  try {
    const uploaded = await uploadMetadataToIpfs({
      title: name,
      description: bio || `Профіль зареєстрованого автора ${name} у CrowdFund dApp`,
      category: "Профіль автора",
    });
    cid = uploaded.cid;
  } catch (err) {
    dom.registerCreatorBtn.disabled = false;
    showTxBanner("error", "Помилка IPFS", decodeError(err, state.contractInterfaces));
    return;
  }

  await runTransaction(
    "Реєстрація автора",
    () => {
      const cr = getWriteContract("CreatorRegistry");
      return cr.registerCreator(ethers.getAddress(rawAddress), name, cid);
    },
    () => {
      dom.registerCreatorForm.reset();
    }
  );

  dom.registerCreatorBtn.disabled = false;
}

async function handleCampaignAction(action, campaignId) {
  if (action === "view-history") {
    state.historyFilters.campaignId = String(campaignId);
    dom.filterCampaignId.value = String(campaignId);
    switchTab("history");
    return;
  }

  if (action === "contribute") {
    const input = document.querySelector(`[data-contribute-input="${campaignId}"]`);
    const amountStr = input?.value?.trim() || "";
    let valueWei;
    try {
      valueWei = ethers.parseEther(amountStr);
      if (valueWei <= 0n) throw new Error();
    } catch {
      showTxBanner("error", "Некоректна сума внеску", "Введіть суму внеску більше 0 ETH.");
      return;
    }

    await runTransaction(`Внесок у кампанію #${campaignId}`, () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.contribute(campaignId, { value: valueWei });
    });
    return;
  }

  if (action === "finalize") {
    await runTransaction(`Фіналізація кампанії #${campaignId}`, () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.finalizeCampaign(campaignId);
    });
    return;
  }

  if (action === "withdraw") {
    await runTransaction(`Виведення коштів кампанії #${campaignId}`, () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.withdrawFunds(campaignId);
    });
    return;
  }

  if (action === "claim-refund") {
    await runTransaction(`Повернення внеску з кампанії #${campaignId}`, () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.claimRefund(campaignId);
    });
    return;
  }

  if (action === "claim-reward") {
    await runTransaction(`Отримання винагороди CFR за кампанію #${campaignId}`, () => {
      const cf = getWriteContract("Crowdfunding");
      return cf.claimReward(campaignId);
    });
  }
}

async function handleToggleCreatorStatus(address, nextStatusBool) {
  const label = nextStatusBool
    ? `Активація автора ${shortAddress(address)}`
    : `Деактивація автора ${shortAddress(address)}`;

  await runTransaction(label, () => {
    const cr = getWriteContract("CreatorRegistry");
    return cr.setCreatorStatus(address, nextStatusBool);
  });
}

async function handleTogglePause(contractName) {
  const isCurrentlyPaused = contractName === "Crowdfunding" ? state.cfPaused : state.crPaused;
  const label = isCurrentlyPaused
    ? `Відновлення роботи ${contractName}`
    : `Аварійна пауза ${contractName}`;

  await runTransaction(label, () => {
    const contract = getWriteContract(contractName);
    return isCurrentlyPaused ? contract.unpause() : contract.pause();
  });
}

// ============================================================================
// Event Listeners Binding
// ============================================================================

function bindUIEvents() {
  // Theme toggle
  dom.themeToggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // Wallet & network actions
  dom.connectWalletBtn.addEventListener("click", () => syncWalletState(true));
  dom.readOnlyConnectBtn.addEventListener("click", () => syncWalletState(true));
  dom.switchNetworkBtn.addEventListener("click", switchToExpectedNetwork);
  dom.retryInitBtn.addEventListener("click", bootstrapApp);
  dom.txBannerCloseBtn.addEventListener("click", hideTxBanner);

  dom.copyAccountBtn.addEventListener("click", () => {
    if (state.account) {
      copyToClipboard(state.account, "Адресу акаунта скопійовано");
    }
  });

  // Tab switching
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Campaigns pagination & refresh
  const goPrev = () => loadCampaignsPage(state.currentPage - 1);
  const goNext = () => loadCampaignsPage(state.currentPage + 1);
  dom.prevPageBtn.addEventListener("click", goPrev);
  dom.prevPageBtnBottom.addEventListener("click", goPrev);
  dom.nextPageBtn.addEventListener("click", goNext);
  dom.nextPageBtnBottom.addEventListener("click", goNext);
  dom.refreshCampaignsBtn.addEventListener("click", () => refreshAllOnChainData());

  // Campaign card delegated actions
  dom.campaignsGrid.addEventListener("click", (e) => {
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      copyToClipboard(copyBtn.dataset.copy, "Скопійовано в буфер обміну");
      return;
    }

    const actionBtn = e.target.closest("[data-action]");
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;
    const campaignId = Number(actionBtn.dataset.campaignId);
    if (campaignId) {
      handleCampaignAction(action, campaignId);
    }
  });

  // Global copy delegation (contracts drawer, tx banner, tables)
  document.addEventListener("click", (e) => {
    if (e.target.closest("#campaignsGrid")) return; // handled above
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      copyToClipboard(copyBtn.dataset.copy, "Скопійовано в буфер обміну");
    }
  });

  // Create campaign deadline mode toggle
  document.querySelectorAll('input[name="deadlineMode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      const isDuration = e.target.value === "duration";
      dom.durationInputs.classList.toggle("hidden", !isDuration);
      dom.datetimeInputs.classList.toggle("hidden", isDuration);
      if (!isDuration && !dom.campaignDeadlineDatetime.value) {
        const defaultDate = new Date((state.chainTimestamp + 3600) * 1000);
        const pad = (n) => String(n).padStart(2, "0");
        dom.campaignDeadlineDatetime.value = `${defaultDate.getFullYear()}-${pad(
          defaultDate.getMonth() + 1
        )}-${pad(defaultDate.getDate())}T${pad(defaultDate.getHours())}:${pad(
          defaultDate.getMinutes()
        )}`;
      }
    });
  });

  dom.createCampaignForm.addEventListener("submit", handleCreateCampaignSubmit);

  // Admin panel
  dom.fillSelfAddressBtn.addEventListener("click", () => {
    if (state.account) {
      dom.creatorAddress.value = state.account;
    } else {
      showTxBanner("info", "Гаманець не підключено", "Спочатку підключіть MetaMask.");
    }
  });

  dom.registerCreatorForm.addEventListener("submit", handleRegisterCreatorSubmit);
  dom.toggleCfPauseBtn.addEventListener("click", () => handleTogglePause("Crowdfunding"));
  dom.toggleCrPauseBtn.addEventListener("click", () => handleTogglePause("CreatorRegistry"));
  dom.refreshCreatorsBtn.addEventListener("click", () => loadCreatorsList());

  dom.creatorsTableBody.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-action="toggle-creator"]');
    if (!btn) return;
    const addr = btn.dataset.creatorAddress;
    const nextStatus = btn.dataset.nextStatus === "true";
    handleToggleCreatorStatus(addr, nextStatus);
  });

  // Operation history filters
  dom.historyFiltersForm.addEventListener("submit", (e) => {
    e.preventDefault();
    state.historyFilters = {
      eventName: dom.filterEventName.value.trim(),
      campaignId: dom.filterCampaignId.value.trim(),
      actor: dom.filterActor.value.trim(),
    };
    loadOperationHistory();
  });

  dom.resetFiltersBtn.addEventListener("click", () => {
    dom.filterEventName.value = "";
    dom.filterCampaignId.value = "";
    dom.filterActor.value = "";
    state.historyFilters = { eventName: "", campaignId: "", actor: "" };
    loadOperationHistory();
  });

  dom.refreshHistoryBtn.addEventListener("click", () => loadOperationHistory());
}

// ============================================================================
// Bootstrap
// ============================================================================

async function bootstrapApp() {
  hideSetupError();

  try {
    state.deployment = await loadDeploymentConfig();
    state.expectedChainId = Number(state.deployment.chainId || 31337);
    renderContractsDrawer();
  } catch (err) {
    dom.networkBadge.className = "pill pill-error";
    dom.networkBadgeText.textContent = "Не розгорнуто";
    showSetupError(decodeError(err));
    // Still check indexer history in case indexer is up
    await loadOperationHistory();
    return;
  }

  // Establish read-only RPC connection first so page renders immediately
  await setupReadContracts();
  updateNetworkAndWalletUI();
  await Promise.all([refreshAllOnChainData(), loadOperationHistory()]);

  // Silently restore already-authorized MetaMask session without popup
  if (window.ethereum) {
    await syncWalletState(false);
  }
}

initTheme();
bindUIEvents();
bootstrapApp();
