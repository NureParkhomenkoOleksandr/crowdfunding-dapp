# Розділ 4. Газовий аналіз, оптимізації та розгортання в Ethereum Sepolia — CrowdFund dApp

Усі газові виміри для виробничих контрактів отримані для компілятора **Solidity `0.8.24`** (`optimizer: true`, `runs: 200`, `evmVersion: "shanghai"`), а дані публічного розгортання та верифікації взяті з реальних чеків мережі **Ethereum Sepolia (`chainId: 11155111`)** та **Sepolia Etherscan V2**.

---

## 4.1. Таблиця витрат газу по функціях (`hardhat-gas-reporter`)

Джерело: `evidence/gas/hardhat-gas-report.txt`.

| Контракт | Метод / Розгортання | Min (gas) | Max (gas) | Avg (gas) | К-сть викликів |
|---|---|---:|---:|---:|---:|
| `CreatorRegistry` | **Deployment** (2.2% block limit Hardhat `60M`) | — | — | **1,331,259** | — |
| `CreatorRegistry` | `registerCreator` | 218,300 | 235,532 | 229,778 | 21 |
| `CreatorRegistry` | `grantRole` | — | — | 51,530 | 1 |
| `CreatorRegistry` | `setCreatorStatus` | 37,983 | 59,968 | 47,405 | 7 |
| `CreatorRegistry` | `pause` | — | — | 47,086 | 5 |
| `CreatorRegistry` | `updateCreatorMetadata` | — | — | 46,991 | 2 |
| `CreatorRegistry` | `revokeRole` | — | — | 29,531 | 1 |
| `CreatorRegistry` | `unpause` | — | — | 25,078 | 2 |
| `RewardToken` | **Deployment** (1.4% block limit Hardhat `60M`) | — | — | **860,967** | — |
| `RewardToken` | `mint` | 40,481 | 74,681 | 67,841 | 5 |
| `RewardToken` | `transfer` | — | — | 53,800 | 2 |
| `RewardToken` | `grantRole` | — | — | 51,491 | 4 |
| `RewardToken` | `pause` | — | — | 47,069 | 3 |
| `RewardToken` | `unpause` | — | — | 25,168 | 2 |
| `Crowdfunding` | **Deployment** (3.0% block limit Hardhat `60M`) | 1,823,708 | 1,823,720 | **1,823,716** | — |
| `Crowdfunding` | `createCampaign` | 153,927 | 171,027 | 164,095 | 37 |
| `Crowdfunding` | `claimReward` | 96,115 | 113,255 | 107,538 | 12 |
| `Crowdfunding` | `contribute` | 40,922 | 74,365 | 57,831 | 38 |
| `Crowdfunding` | `grantRole` | — | — | 51,552 | 1 |
| `Crowdfunding` | `pause` | — | — | 47,042 | 2 |
| `Crowdfunding` | `withdrawFunds` | — | — | 44,632 | 11 |
| `Crowdfunding` | `claimRefund` | — | — | 39,897 | 14 |
| `Crowdfunding` | `finalizeCampaign` | 35,659 | 54,027 | 36,257 | 31 |
| `Crowdfunding` | `unpause` | — | — | 25,101 | 2 |

---

## 4.2. Дві реалізовані оптимізації газу («до і після»)

Відтворюваний бенчмарк `npm run gas:benchmark` (`scripts/gas-benchmark.ts`) порівнює три ідентичні за функціональністю версії головного контракту:
1. **`CrowdfundingBaseline`** (`contracts/test/CrowdfundingBaseline.sol`) — початкова версія без оптимізацій (6 фіксованих `uint256`-слотів у `struct Campaign`, `string memory metadataCid`, повторні звернення до storage, стандартна арифметика).
2. **`CrowdfundingOpt1`** (`contracts/test/CrowdfundingOpt1.sol`) — **Оптимізація № 1 (Storage Struct Packing):** ущільнення структури `Campaign` із 6 до **2 фіксованих слотів** (`Slot 0`: `address` 20B + `uint64` 8B + `CampaignState` 1B = 29B; `Slot 1`: `uint96` 12B + `uint96` 12B + `uint32` 4B = 28B) + динамічний `metadataCid`, звуження `_contributions` до `uint96`.
3. **`Crowdfunding`** (`contracts/Crowdfunding.sol`, фінал) — **Оптимізація № 1 + Оптимізація № 2 (Кешування storage-полів у стеку, `string calldata` та безпечний `unchecked`):** усунення зайвого копіювання `metadataCid` у memory, кешування посилань і полів `Campaign storage campaign` у локальних змінних, `unchecked` виключно для обмежених інкрементів (`++i`, `++_campaignCount`) і попередньо провалідованої суми `uint96`.

Джерело: `evidence/gas/gas-optimization-comparison.md` та `.json`.

| Операція | `CrowdfundingBaseline` (gas) | `CrowdfundingOpt1` (gas) | Дельта Опт. 1 | Фінал `Crowdfunding` (gas) | Дельта Опт. 2 | Загальна економія |
|---|---:|---:|---:|---:|---:|---:|
| Deployment (`Crowdfunding`) | 1,841,474 | 1,950,914 | +109,440 (+5.94%) | **1,823,720** | −127,194 (−6.52%) | **−17,754 (−0.96%)** |
| `createCampaign` (1-ша кампанія) | 199,812 | 171,299 | −28,513 (−14.27%) | **171,027** | −272 (−0.16%) | **−28,785 (−14.41%)** |
| `createCampaign` (2-га кампанія) | 182,712 | 154,199 | −28,513 (−15.61%) | **153,927** | −272 (−0.18%) | **−28,785 (−15.75%)** |
| `contribute` (1-й внесок) | 100,028 | 59,734 | −40,294 (−40.28%) | **58,325** | −1,409 (−2.36%) | **−41,703 (−41.69%)** |
| `contribute` (повторний внесок) | 43,505 | 41,991 | −1,514 (−3.48%) | **40,922** | −1,069 (−2.55%) | **−2,583 (−5.94%)** |
| `finalizeCampaign` | 57,270 | 36,129 | −21,141 (−36.91%) | **35,659** | −470 (−1.30%) | **−21,611 (−37.74%)** |
| `withdrawFunds` | 46,989 | 44,941 | −2,048 (−4.36%) | **44,632** | −309 (−0.69%) | **−2,357 (−5.02%)** |
| `claimReward` | 113,625 | 113,683 | +58 (+0.05%) | **113,255** | −428 (−0.38%) | **−370 (−0.33%)** |
| `claimRefund` | 39,834 | 39,902 | +68 (+0.17%) | **39,897** | −5 (−0.01%) | +63 (+0.16%) |
| `getCampaigns(0, 5)` (view estimate) | 132,657 | 90,994 | −41,663 (−31.41%) | **90,534** | −460 (−0.51%) | **−42,123 (−31.75%)** |

---

## 4.3. Розгортання та верифікація в Ethereum Sepolia (`chainId: 11155111`)

Усі три виробничі смарт-контракти розгорнуті в публічній тестовій мережі **Ethereum Sepolia** з блоку **`12322074`** (`2026-12-12T11:40:48.029Z`) та успішно верифіковані на **Sepolia Etherscan V2** (`allVerified: true`, `allOnChainAssertionsPassed: true`).

Джерела: `evidence/deploy/sepolia-deployment.json`, `evidence/deploy/sepolia-verification.json`, `evidence/deploy/sepolia-onchain-check.json`.

- **Deployer / Admin:** `0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF`
- **Параметри розгортання:** `REWARD_TOKEN_NAME = "CrowdFund Reward"`, `REWARD_TOKEN_SYMBOL = "CFR"`, `REWARD_RATE = 100`.
- **On-chain перевірка (`evidence/deploy/sepolia-onchain-check.json`):**
  - `CreatorRegistry`: байткод `5,654` байт, `deployerHasAdminRole: true`, `deployerHasPauserRole: true`, `paused: false`.
  - `RewardToken`: байткод `3,331` байт, `name = "CrowdFund Reward"`, `symbol = "CFR"`, `decimals = 18`, `deployerHasAdminRole: true`, `crowdfundingHasMinterRole: true`, `paused: false`.
  - `Crowdfunding`: байткод `7,815` байт, `wiringMatchesDeployment: true`, `rewardRate = 100`, `deployerHasAdminRole: true`, `deployerHasPauserRole: true`, `paused: false`.
  - Загальний статус: **`allOnChainAssertionsPassed: true`**.

### Таблиця 4.1. Верифіковані контракти в Sepolia Etherscan V2

| Контракт | Адреса (Sepolia `11155111`) | Аргументи конструктора (`constructorArgs`) | Посилання на верифікований код (Etherscan V2) | Статус |
|---|---|---|---|---|
| **`CreatorRegistry`** | `0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e` | `["0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF"]` | https://sepolia.etherscan.io/address/0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e#code | **Verified (`solc 0.8.24`)** |
| **`RewardToken`** | `0x82837F6Af510246bf61a7B7480FdEc26153aca50` | `["CrowdFund Reward", "CFR", "0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF"]` | https://sepolia.etherscan.io/address/0x82837F6Af510246bf61a7B7480FdEc26153aca50#code | **Verified (`solc 0.8.24`)** |
| **`Crowdfunding`** | `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` | `["0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e", "0x82837F6Af510246bf61a7B7480FdEc26153aca50", "100", "0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF"]` | https://sepolia.etherscan.io/address/0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7#code | **Verified (`solc 0.8.24`)** |

### Таблиця 4.2. Усі 4 транзакції розгортання у Sepolia (блоки `12322074–12322077`)

| # | Операція | Блок | Transaction Hash | `gasUsed` | `effectiveGasPrice` (wei) | Вартість (wei) | Вартість (ETH) |
|---|---|---:|---|---:|---:|---:|---:|
| 1 | Deploy `CreatorRegistry` | `12322074` | [`0xe47e7cb1...232675de2`](https://sepolia.etherscan.io/tx/0xe47e7cb11e9d6ad6646482516705cd35805ffdb718b949f04e6c1aa232675de2) | `9,182,781` | `2,000,038` | `18,365,910,945,678` | `0.000018365910945678` |
| 2 | Deploy `RewardToken` | `12322075` | [`0x43c8b0c8...676f5d2814`](https://sepolia.etherscan.io/tx/0x43c8b0c87926c7dbd98fa81507dd411584a7fc4cae67267efdc47b676f5d2814) | `5,710,487` | `2,000,036` | `11,421,179,577,532` | `0.000011421179577532` |
| 3 | Deploy `Crowdfunding` | `12322076` | [`0x3e6ef22d...98d2a2793c3`](https://sepolia.etherscan.io/tx/0x3e6ef22df4011f6ba1216f1e4ccbac20669b77ebfbe63933d88d698d2a2793c3) | `12,637,700` | `35` | `442,319,500` | `0.000000000442319500` |
| 4 | `RewardToken.grantRole(MINTER_ROLE, Crowdfunding)` | `12322077` | [`0xfa1c7306...16cba4e6afbb`](https://sepolia.etherscan.io/tx/0xfa1c73060419a7629093636c273e0110327eab8940b1406d34ed16cba4e6afbb) | `133,511` | `37` | `4,939,907` | `0.000000000004939907` |
| **Разом** | **4 транзакції** | **`12322074–12322077`** | — | **`27,664,479`** | — | **`29,787,537,782,617`** | **`0.000029787537782617`** |

*(Примітка: локальне розгортання на Hardhat `chainId: 31337` зафіксовано в `evidence/deploy/localhost-deployment.json`: `CreatorRegistry` `0x5FbDB2315678afecb367f032d93F642f64180aa3`, `RewardToken` `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`, `Crowdfunding` `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0`.)*

---

## 4.4. Технічне пояснення різниці між попередньою оцінкою та фактичною витратою газу в Sepolia

Джерела: `evidence/deploy/sepolia-gas-estimate-wei.json`, `evidence/deploy/sepolia-onchain-check.json`, `evidence/deploy/sepolia-live-accounts-and-gas-analysis.json`.

### Звірка балансу Deployer до 1 wei
- **Баланс до розгортання (блок `12322070`):** `33,639,061,666,216,158 wei` (`0.033639061666216158 ETH`).
- **Попередня оцінка (блок `12322070`):** `4,300,000 gas` (із буфером поверх локального виміру Hardhat `shanghai`: `4,067,446 gas`) × `108 wei` (`maxFeePerGas` при `baseFee = 53 wei`, `maxPriorityFee = 2 wei`) = **`464,400,000 wei`** (`0.0000000004644 ETH`).
- **Фактична витрата в Sepolia (блоки `12322074–12322077`):** **`27,664,479 gas`** і **`29,787,537,782,617 wei`** (**`0.000029787537782617 ETH`**).
- **Залишок балансу після розгортання:** `33,609,274,128,433,541 wei` (`0.033609274128433541 ETH`).
- **Арифметична перевірка:** `33,639,061,666,216,158 − 29,787,537,782,617 = 33,609,274,128,433,541 wei` — **точний збіг до `1 wei`**.

### Дві об'єктивні причини розбіжності між оцінкою та фактом

#### Причина 1. Підвищення вартості створення стану в мережі Sepolia за EIP-8037 (оновлення Glamsterdam)
У публічній мережі Ethereum Sepolia (актуальний ліміт газу блоку — **`200,000,000 gas`**, оновлення протоколу **Glamsterdam**) діє пропозиція **EIP-8037 (State Creation Gas Cost Increase — Cost Per State Byte)**, яка суттєво підвищила газову вартість створення нового персистентного стану (запис байткоду нових контрактів і виділення нових слотів storage) приблизно в **6.5–7 разів** порівняно з локальною EVM Hardhat (`evmVersion: "shanghai"`, ліміт блоку `60,000,000 gas`):

| Операція | Hardhat EVM (`shanghai`, gas) | Ethereum Sepolia (`Glamsterdam` / EIP-8037, gas) | Співвідношення |
|---|---:|---:|---:|
| Deploy `CreatorRegistry` (`5,654` B runtime) | `1,331,259` | **`9,182,781`** | `×6.90` |
| Deploy `RewardToken` (`3,331` B runtime) | `860,967` | **`5,710,487`** | `×6.63` |
| Deploy `Crowdfunding` (`7,815` B runtime) | `1,823,720` | **`12,637,700`** | `×6.93` |
| `RewardToken.grantRole(MINTER_ROLE, ...)` (1 новий слот storage) | `51,500` | **`133,511`** | `×2.59` |
| **Разом (4 транзакції)** | **`4,067,446`** | **`27,664,479`** | **`×6.80`** |

#### Причина 2. Динамічна пріоритетна комісія (`maxPriorityFeePerGas`) між блоками `12322074–12322077`
- Для перших двох транзакцій (`CreatorRegistry` у блоці `12322074` із `blockBaseFee = 38 wei` та `RewardToken` у блоці `12322075` із `blockBaseFee = 36 wei`) провайдер сформував пріоритетну надбавку `~2,000,000 wei` (`0.002 gwei`), через що `effectiveGasPrice` склав **`2,000,038 wei`** і **`2,000,036 wei`** відповідно — ці дві транзакції сформували `99.998%` сумарної вартості в ETH (`29,787,090,523,210 wei`).
- Для транзакцій № 3–4 (`Crowdfunding` у блоці `12322076` та `grantRole` у блоці `12322077`) `effectiveGasPrice` опустився до **`35 wei`** і **`37 wei`** (`baseFee` `33`/`30 wei` + мінімальний tip `2`/`7 wei`), тож їхня сумарна вартість склала лише `447,259,407 wei` (`0.000000000447 ETH`).

**Практичний підсумок:** попри 6.8-кратне зростання одиниць газу через EIP-8037 та короткочасний tip `0.002 gwei` у перших двох блоках, загальна вартість повного розгортання всіх трьох контрактів і налаштування `MINTER_ROLE` становила лише **`0.00002979 ETH`** — тобто **`< 0.09%`** початкового тестового балансу (`0.033639 ETH`).

---

## 4.5. Окреме порівняння витрат газу в робочих операціях (Hardhat vs Sepolia)

Вимірювання Hardhat (п. 4.1–4.2) та фактичні чеки Ethereum Sepolia (10 транзакцій ручної демонстрації, `evidence/e2e/sepolia-manual-demo-results.json`) наводяться **окремо**, оскільки в Sepolia діє підвищена вартість створення нових слотів storage (EIP-8037 Glamsterdam) та смарт-делегування гаманця (EIP-7702) на окремих транзакціях:

| Операція | Hardhat EVM `shanghai` (avg, gas) | Факт у Ethereum Sepolia (gas) | Коментар |
|---|---:|---:|---|
| `registerCreator` | `229,778` | `1,244,206` (блок `12322536`) | Створення нових слотів профілю + `CREATOR_ROLE` під EIP-8037 |
| `createCampaign` (`#1` / `#2`) | `164,095` | `872,956` / `775,048` | Запис нової структури `Campaign` + 59B `metadataCid` під EIP-8037 |
| `contribute` (`#1` / `#2`) | `57,831` | `153,545` / `153,545` | Ідентичне значення в обох кампаніях (1 новий слот `_contributions`) |
| `finalizeCampaign` (`#1` / `#2`) | `36,257` | `259,219` / `216,235` | Перехід стану + делегований виклик MetaMask |
| `withdrawFunds` (`#1`) | `44,632` | `51,187` (блок `12322883`) | Без створення нових слотів storage — майже збігається з Hardhat |
| `claimReward` (`#1`, `0.1 CFR`) | `107,538` | `585,024` (блок `12322888`) | Ініціалізація слота `_rewardClaimed` + перший баланс `CFR` у `RewardToken` |
| `claimRefund` (`#2`) | `39,897` | `49,002` (блок `12322936`) | Обнулення слота `_contributions` (з поверненням газу) — майже збігається з Hardhat |
