import { ethers } from "ethers";

/**
 * Known role hashes for human-readable decoding of AccessControlUnauthorizedAccount.
 */
const ROLE_LABELS = {
  [ethers.ZeroHash]: "Адміністратор (DEFAULT_ADMIN_ROLE)",
  [ethers.id("CREATOR_ROLE")]: "Автор кампанії (CREATOR_ROLE)",
  [ethers.id("PAUSER_ROLE")]: "Оператор паузи (PAUSER_ROLE)",
  [ethers.id("MINTER_ROLE")]: "Емітент винагород (MINTER_ROLE)",
};

const STATE_LABELS = {
  0: "Активна",
  1: "Успішна",
  2: "Провалена",
  3: "Виплачено",
};

/**
 * Fallback ABI fragment definitions in case an error is raised before/outside
 * the primary ABI or with an alternate parameter signature.
 */
const FALLBACK_ERROR_ABI = [
  "error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)",
  "error AccessControlBadConfirmation()",
  "error EnforcedPause()",
  "error ExpectedPause()",
  "error ReentrancyGuardReentrantCall()",
  "error ZeroAddress()",
  "error ZeroAmount()",
  "error EmptyName()",
  "error EmptyMetadataCid()",
  "error CreatorAlreadyRegistered(address creator)",
  "error CreatorNotFound(address creator)",
  "error CreatorInactive(address creator)",
  "error InvalidPaginationLimit(uint256 limit)",
  "error NotActiveCreator(address account)",
  "error InvalidGoal()",
  "error InvalidDeadline(uint256 deadline, uint256 currentTime)",
  "error CampaignNotFound(uint256 campaignId)",
  "error InvalidCampaignState(uint256 campaignId, uint8 expected, uint8 actual)",
  "error CampaignDeadlinePassed(uint256 campaignId, uint256 deadline)",
  "error ZeroContribution()",
  "error AmountExceedsLimit(uint256 amount)",
  "error CampaignStillActive(uint256 campaignId, uint256 deadline)",
  "error NotCampaignCreator(uint256 campaignId, address caller)",
  "error EthTransferFailed(address recipient, uint256 amount)",
  "error NothingToRefund(uint256 campaignId, address backer)",
  "error NoContribution(uint256 campaignId, address backer)",
  "error RewardAlreadyClaimed(uint256 campaignId, address backer)",
  "error InvalidRewardRate()",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InvalidSender(address sender)",
  "error ERC20InvalidReceiver(address receiver)",
];

const FALLBACK_INTERFACES = [new ethers.Interface(FALLBACK_ERROR_ABI)];

function shortAddr(addr) {
  if (!addr || typeof addr !== "string" || addr.length < 10) return String(addr || "");
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatRole(roleHash) {
  if (!roleHash) return "невідома роль";
  const key = String(roleHash).toLowerCase();
  return ROLE_LABELS[key] || "потрібна роль доступу";
}

function formatState(stateValue) {
  const num = Number(stateValue);
  return STATE_LABELS[num] ?? `Стан #${num}`;
}

/**
 * Translates a parsed Solidity custom error name and arguments into Ukrainian.
 */
function translateCustomError(name, args = []) {
  switch (name) {
    // OpenZeppelin AccessControl
    case "AccessControlUnauthorizedAccount": {
      const account = args?.[0];
      const role = args?.[1];
      return `Недостатньо прав доступу для акаунта ${shortAddr(account)}. Потрібна роль: ${formatRole(role)}.`;
    }
    case "AccessControlBadConfirmation":
      return "Некоректне підтвердження відмови від ролі доступу.";

    // OpenZeppelin Pausable
    case "EnforcedPause":
      return "Контракт перебуває у режимі аварійної паузи. Дію тимчасово заблоковано адміністратором.";
    case "ExpectedPause":
      return "Контракт зараз не перебуває на паузі.";

    // OpenZeppelin ReentrancyGuard
    case "ReentrancyGuardReentrantCall":
      return "Заблоковано спробу повторного входу (Reentrancy). Операцію відхилено захистом контракту.";

    // CreatorRegistry & RewardToken shared errors
    case "ZeroAddress":
      return "Вказано нульову Ethereum-адресу (0x000...000). Введіть коректну адресу.";
    case "ZeroAmount":
      return "Сума операції має бути більшою за нуль.";
    case "EmptyName":
      return "Ім'я автора не може бути порожнім.";
    case "EmptyMetadataCid":
      return "IPFS CID метаданих не може бути порожнім. Спочатку завантажте метадані в IPFS.";
    case "CreatorAlreadyRegistered":
      return "Ця адреса вже зареєстрована у реєстрі авторів.";
    case "CreatorNotFound":
      return "Автора з такою адресою не знайдено в реєстрі.";
    case "CreatorInactive":
      return "Профіль автора деактивовано адміністратором.";
    case "InvalidPaginationLimit":
      return "Некоректний розмір сторінки пагінації (допустимо від 1 до 50).";

    // Crowdfunding custom errors
    case "NotActiveCreator":
      return "Створювати кампанії може лише зареєстрований та активний автор (CREATOR_ROLE).";
    case "InvalidGoal":
      return "Цільова сума збору має бути більшою за 0 ETH і не перевищувати ліміт контракту.";
    case "InvalidDeadline":
      return "Дедлайн кампанії має бути у майбутньому (пізніше поточного часу блокчейну).";
    case "CampaignNotFound":
      return args?.length
        ? `Кампанію #${args[0]} не знайдено у смарт-контракті.`
        : "Вказану кампанію не знайдено у смарт-контракті.";
    case "InvalidCampaignState":
      if (args?.length >= 3) {
        return `Кампанія #${args[0]} перебуває у стані «${formatState(args[2])}», тоді як для цієї дії потрібен стан «${formatState(args[1])}».`;
      }
      if (args?.length === 2) {
        return `Неприпустимий стан кампанії для цієї дії (поточний стан: «${formatState(args[1])}», очікуваний: «${formatState(args[0])}»).`;
      }
      return "Поточний стан кампанії не дозволяє виконати цю операцію.";
    case "CampaignDeadlinePassed":
      return "Термін збору коштів (дедлайн) для цієї кампанії вже минув. Внески більше не приймаються.";
    case "ZeroContribution":
      return "Сума внеску повинна бути більшою за 0 ETH.";
    case "AmountExceedsLimit":
      return "Сума внеску перевищує максимально допустимий ліміт зберігання контракту.";
    case "CampaignStillActive":
      return "Кампанія ще триває: фіналізація можлива лише після настання дедлайну.";
    case "NotCampaignCreator":
      return "Вивести зібрані кошти може виключно автор цієї кампанії.";
    case "EthTransferFailed":
      return "Не вдалося виконати переказ ETH на адресу отримувача.";
    case "NothingToRefund":
      return "У вас немає внеску для повернення в цій проваленій кампанії (або кошти вже повернено).";
    case "NoContribution":
      return "Ви не робили внеску в цю кампанію, тому не маєте права на винагороду CFR.";
    case "RewardAlreadyClaimed":
      return "Винагороду CFR за цією кампанією вже було отримано раніше.";
    case "InvalidRewardRate":
      return "Некоректна ставка винагороди CFR.";

    // ERC-20 standard errors
    case "ERC20InsufficientBalance":
      return "Недостатньо токенів CFR на балансі для виконання операції.";
    case "ERC20InvalidSender":
      return "Некоректна адреса відправника токенів CFR.";
    case "ERC20InvalidReceiver":
      return "Некоректна адреса отримувача токенів CFR.";

    default:
      return `Смарт-контракт відхилив операцію (${name}).`;
  }
}

/**
 * Recursively extracts hex revert data from ethers v6 / MetaMask / Hardhat error objects.
 */
function extractRevertData(err, depth = 0) {
  if (!err || depth > 6) return null;

  if (typeof err === "string" && /^0x[0-9a-fA-F]{8,}$/.test(err)) {
    return err;
  }

  const candidates = [
    err.data,
    err.error?.data,
    err.info?.error?.data,
    err.info?.error?.data?.data,
    err.cause?.data,
    err.revert?.data,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && /^0x[0-9a-fA-F]{8,}$/.test(candidate)) {
      return candidate;
    }
    if (candidate && typeof candidate === "object") {
      const nested = extractRevertData(candidate, depth + 1);
      if (nested) return nested;
    }
  }

  if (err.error && typeof err.error === "object") {
    const nested = extractRevertData(err.error, depth + 1);
    if (nested) return nested;
  }
  if (err.info && typeof err.info === "object") {
    const nested = extractRevertData(err.info, depth + 1);
    if (nested) return nested;
  }
  if (err.cause && typeof err.cause === "object") {
    const nested = extractRevertData(err.cause, depth + 1);
    if (nested) return nested;
  }

  return null;
}

/**
 * Strips raw hex payloads so users never see ugly hex revert blobs.
 */
function containsRawHex(text) {
  return /0x[0-9a-fA-F]{10,}/.test(text || "");
}

/**
 * Decodes any wallet, RPC, or smart contract error into a clean Ukrainian message.
 *
 * @param {unknown} error - Caught error object.
 * @param {ethers.Interface[]} [contractInterfaces=[]] - Interfaces built from deployed ABIs.
 * @returns {string} Human-readable Ukrainian error message.
 */
export function decodeError(error, contractInterfaces = []) {
  if (!error) {
    return "Виникла невідома помилка під час виконання операції.";
  }

  // Plain string or custom validation error thrown by frontend code
  if (typeof error === "string") {
    return containsRawHex(error)
      ? "Операцію відхилено смарт-контрактом."
      : error;
  }

  const code =
    error.code ??
    error.info?.error?.code ??
    error.error?.code ??
    error.cause?.code;

  const rawMessage = String(
    error.shortMessage || error.message || error.info?.error?.message || ""
  );
  const lowerMsg = rawMessage.toLowerCase();

  // 1. MetaMask user rejection
  if (
    code === "ACTION_REJECTED" ||
    code === 4001 ||
    lowerMsg.includes("user rejected") ||
    lowerMsg.includes("user denied")
  ) {
    return "Транзакцію скасовано користувачем у MetaMask.";
  }

  // 2. MetaMask pending request
  if (code === -32002 || lowerMsg.includes("already processing")) {
    return "У MetaMask вже відкрито запит на підтвердження. Перевірте вікно гаманця.";
  }

  // 3. Insufficient ETH funds
  if (
    code === "INSUFFICIENT_FUNDS" ||
    lowerMsg.includes("insufficient funds")
  ) {
    return "Недостатньо ETH на балансі акаунта для суми переказу та сплати комісії (gas).";
  }

  // 4. Pre-parsed ethers v6 revert object
  if (error.revert?.name) {
    return translateCustomError(error.revert.name, error.revert.args || []);
  }

  // 5. Decode custom error from revert hex data across all 3 deployed contract ABIs + fallback
  const revertData = extractRevertData(error);
  if (revertData && revertData !== "0x") {
    const allInterfaces = [...contractInterfaces, ...FALLBACK_INTERFACES];
    for (const iface of allInterfaces) {
      if (!iface) continue;
      try {
        const parsed = iface.parseError(revertData);
        if (parsed?.name) {
          return translateCustomError(parsed.name, parsed.args);
        }
      } catch {
        // Try next interface
      }
    }

    // Standard Error(string) selector 0x08c379a0
    if (revertData.startsWith("0x08c379a0") && revertData.length > 10) {
      try {
        const [reason] = ethers.AbiCoder.defaultAbiCoder().decode(
          ["string"],
          "0x" + revertData.slice(10)
        );
        if (reason && !containsRawHex(reason)) {
          return `Смарт-контракт відхилив виклик: ${reason}`;
        }
      } catch {
        // Ignore decode failure
      }
    }

    // Panic(uint256) selector 0x4e487b71
    if (revertData.startsWith("0x4e487b71")) {
      return "Виникла внутрішня арифметична помилка смарт-контракту (переповнення або ділення на нуль).";
    }
  }

  // 6. Hardhat / RPC text reason matching custom error names
  const customErrorMatch = rawMessage.match(
    /custom error '([A-Za-z0-9_]+)\([^)]*\)'/i
  );
  if (customErrorMatch?.[1]) {
    return translateCustomError(customErrorMatch[1], []);
  }

  // 7. Network / RPC / Nonce errors
  if (
    code === "NETWORK_ERROR" ||
    lowerMsg.includes("failed to fetch") ||
    lowerMsg.includes("could not detect network") ||
    lowerMsg.includes("connection refused") ||
    lowerMsg.includes("econnrefused")
  ) {
    return "Немає з'єднання з вузлом блокчейну (RPC). Перевірте, чи запущено локальний вузол Hardhat або вибрано правильну мережу.";
  }

  if (code === "NONCE_EXPIRED" || lowerMsg.includes("nonce too low")) {
    return "Конфлікт nonce транзакції. Спробуйте скинути активність тестового акаунта у MetaMask або повторіть спробу.";
  }

  if (code === "REPLACEMENT_UNDERPRICED") {
    return "Попередня транзакція ще очікує підтвердження. Дочекайтеся її завершення та повторіть спробу.";
  }

  if (code === "BAD_DATA" || lowerMsg.includes("could not decode result data")) {
    return "Контракт не знайдено за вказаною адресою у поточній мережі. Перевірте обрану мережу в MetaMask та актуальність розгортання.";
  }

  if (code === "CALL_EXCEPTION") {
    return "Транзакцію відхилено умовами смарт-контракту. Перевірте права доступу, стан кампанії, дедлайн та введені параметри.";
  }

  // 8. Safe fallback for frontend-thrown Ukrainian errors (e.g. validation / API errors)
  if (error.message && !containsRawHex(error.message) && !error.code) {
    return error.message;
  }

  return "Не вдалося виконати операцію. Перевірте параметри, стан кампанії та підключення до мережі.";
}
