# CrowdFund dApp

Децентралізована платформа краудфандингу з гарантованим поверненням коштів та ERC-20 винагородами вкладників на базі **Ethereum** (**Solidity `0.8.24`**, **OpenZeppelin v5**, **IPFS Kubo**, **Event Indexer**, **Vite + ethers.js v6**).  
Виконано в межах Практичного заняття № 2 з дисципліни «Технологія блокчейн та машинне навчання» (**варіант A — Краудфандинг із поверненням коштів**).

- **Публічний репозиторій GitHub:** https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp
- **Тестова мережа:** Ethereum Sepolia (`chainId: 11155111`, блок розгортання `12322074`)

---

## 1. Архітектура та компоненти

1. **Три виробничі смарт-контракти (`contracts/`, взаємодія виключно через інтерфейси `contracts/interfaces/`):**
   - **`CreatorRegistry.sol` (`ICreatorRegistry`)** — реєстр перевірених авторів кампаній, рольова модель (`DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`), пагіноване читання `getCreators(offset, limit)` (`MAX_PAGE_SIZE = 50`), аварійна зупинка (`Pausable`).
   - **`RewardToken.sol` (`IRewardToken`)** — ERC-20 токен винагород **CrowdFund Reward (`CFR`)**; право карбування (`MINTER_ROLE`) має виключно контракт `Crowdfunding`.
   - **`Crowdfunding.sol` (`ICrowdfunding`)** — управління кампаніями (`Active → Successful → PaidOut` або `Active → Failed`), внески ETH, перевірка дедлайнів та цільової суми, **Pull Payments** (`withdrawFunds`, `claimRefund`, `claimReward`), пагінація `getCampaigns(offset, limit)`, **Checks-Effects-Interactions (CEI)**, `ReentrancyGuard`, `Pausable` та 100% Custom Errors + NatSpec.
2. **Ізольована демонстрація вразливості та бенчмарк газу (`contracts/test/`, виключені з публічного деплою):**
   - `VulnerableCrowdfunding.sol` та `ReentrancyAttacker.sol` — демонстрація успішної Reentrancy-атаки на вразливу версію та відбитої атаки на виробничий `Crowdfunding`.
   - `CrowdfundingBaseline.sol` та `CrowdfundingOpt1.sol` — еталонні контракти для відтворюваного порівняння двох газових оптимізацій «до і після».
3. **Вебінтерфейс (`frontend/`):**
   - Vite + Vanilla JavaScript + ethers.js v6 + MetaMask;
   - виявлення та перемикання мережі, відображення балансів ETH/CFR і ролей, статуси транзакцій із посиланнями на Etherscan, автоматичне оновлення за подіями, зрозуміле декодування помилок українською без сирого hex, вкладка «Історія операцій» та згортаний блок «Технічна інформація».
4. **Два реалізовані додаткові завдання:**
   - **IPFS (`ipfs/ipfsService.ts`, `docker-compose.ipfs.yml`):** зберігання канонічних JSON-метаданих кампаній і профілів у реальному **IPFS Kubo `v0.43.1`** (або **Pinata**), у блокчейні зберігається виключно `CIDv1` (`bafkrei...`) з криптографічною перевіркою цілісності.
   - **Власний мінімальний індексатор подій (`indexer/`):** історичний backfill чанками по `2000` блоків (`provider.getLogs`), живе опитування нових блоків, гарантована дедуплікація `${txHash}:${logIndex}` (`0` дублікатів), HTTP API (`/health`, `/api/events`, `/api/ipfs`, `/ipfs/:cid`).

---

## 2. Технологічний стек

- **Смарт-контракти:** Solidity `0.8.24` (`shanghai`, optimizer `runs: 200`), Hardhat `2.30.0`, OpenZeppelin Contracts `5.6.1`
- **Тестування та безпека:** TypeScript `5.9.3`, ethers.js `6.17.0`, `solidity-coverage 0.8.17`, Slither `0.11.6`, `hardhat-gas-reporter`, Playwright (`playwright-core`)
- **Інфраструктура та UI:** Node.js `>= 20` (перевірено на `v24.16.0`), IPFS Kubo `v0.43.1` (Docker), Vite `6.4.6`, Vanilla JS, MetaMask

---

## 3. Верифіковані контракти в Ethereum Sepolia (`chainId: 11155111`)

Усі три виробничі контракти розгорнуті в блоках **`12322074–12322077`** (загальна вартість `0.000029787537782617 ETH`) та верифіковані в **Sepolia Etherscan V2**:

| Контракт | Адреса в Sepolia | Верифікований код (Etherscan V2) |
|---|---|---|
| **`CreatorRegistry`** | `0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e` | https://sepolia.etherscan.io/address/0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e#code |
| **`RewardToken` (`CFR`)** | `0x82837F6Af510246bf61a7B7480FdEc26153aca50` | https://sepolia.etherscan.io/address/0x82837F6Af510246bf61a7B7480FdEc26153aca50#code |
| **`Crowdfunding`** | `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` | https://sepolia.etherscan.io/address/0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7#code |

---

## 4. Встановлення та налаштування `.env`

```bash
# 1. Клонування та встановлення залежностей
git clone https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp.git
cd crowdfunding-dapp
npm install
npm --prefix frontend install

# 2. Створення файлу змінних середовища за зразком (для локальної мережі секрети не потрібні)
cp .env.example .env
```

У [`.env.example`](.env.example) описано всі змінні (`SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY` або `SEPOLIA_PRIVATE_KEY`, `ETHERSCAN_API_KEY`, `IPFS_MODE`, `IPFS_API_URL`, `IPFS_GATEWAY_URL`, `PINATA_JWT`, параметри індексатора). Файл `.env` додано до `.gitignore` і не зберігається в репозиторії.

---

## 5. Локальний запуск повного стеку (Hardhat + IPFS + Індексатор + UI)

```bash
# Термінал 1 — локальна мережа Hardhat (chainId 31337)
npm run node

# (Опціонально) Реальний локальний вузол IPFS Kubo v0.43.1 у Docker:
# docker compose -f docker-compose.ipfs.yml up -d
# та IPFS_MODE=kubo у .env

# Термінал 2 — розгортання контрактів + запуск індексатора та IPFS-шлюзу (:4000)
npm run deploy:local
npm run indexer

# Термінал 3 — вебінтерфейс Vite (http://127.0.0.1:5173)
npm run frontend:dev
```

Консольний локальний E2E-сценарій від 4 акаунтів: `npm run demo:local`.

---

## 6. Підключення та робота з Ethereum Sepolia

```bash
# 1. Перевірка готовності оточення (read-only, 0 транзакцій)
npm run preflight:sepolia

# 2. Запуск реального вузла IPFS Kubo v0.43.1
docker compose -f docker-compose.ipfs.yml up -d

# 3. Запуск індексатора проти розгорнутих контрактів Sepolia (PowerShell)
$env:DEPLOYMENTS_FILE="deployments/sepolia.json"; $env:INDEXER_STATE_FILE=".indexer-state-sepolia.json"; $env:IPFS_MODE="kubo"; npm run indexer

# 4. Запуск вебінтерфейсу (http://127.0.0.1:5173)
npm run frontend:dev
```

Для власного повторного розгортання та верифікації доступні команди `npm run deploy:sepolia` і `npm run verify:sepolia` (детальна інструкція: [`docs/sepolia-deployment-guide.md`](docs/sepolia-deployment-guide.md)).

---

## 7. Команди тестування та результати перевірок

```bash
npm run compile            # Компіляція смарт-контрактів (solc 0.8.24)
npm test                   # 52 модульні та інтеграційні тести (включно з атакою Reentrancy)
npm run coverage           # Покриття виробничих контрактів (solidity-coverage)
npm run gas-report         # Газовий звіт по функціях
npm run gas:benchmark      # Порівняння 2 газових оптимізацій «до і після»
npm run slither            # Статичний аналіз Slither 0.11.6
npm run verify:kubo        # Жива інтеграційна перевірка IPFS Kubo v0.43.1
npm run test:e2e:browser   # 10 браузерних E2E-сценаріїв Playwright у реальному Chrome
npm run frontend:build     # Продакшн-збірка фронтенду Vite
```

### Фактичні результати перевірок

| Перевірка | Результат | Доказ |
|---|---|---|
| **Hardhat unit & integration tests** | **52 / 52 passing** | `evidence/tests/test-results.txt` |
| **Покриття коду (`solidity-coverage`)** | **100.00% Lines / 98.81% Branches / 100.00% Stmts / 100.00% Funcs** | `evidence/coverage/coverage-report.txt` |
| **Демонстрація Reentrancy** | Вразливий контракт: викрадено `3.0 ETH` (`reentrancyCount = 3`); виробничий `Crowdfunding`: атака відбита | `test/ReentrancyAttack.test.ts` |
| **Slither `0.11.6`** | **0 High, 0 Medium, 0 Reentrancy** у виробничих контрактах (7 Low/Info обґрунтовано) | `evidence/slither/slither-production.txt`, `docs/security-analysis.md` |
| **Оптимізації газу (2 оптимізації)** | До **−41.69%** (`contribute`), **−37.74%** (`finalizeCampaign`), **−31.75%** (`getCampaigns`) | `evidence/gas/gas-optimization-comparison.md` |
| **Playwright browser E2E** | **10 / 10 passing** (`pageErrors = 0`, `consoleErrors = 0`) | `evidence/e2e/playwright-e2e-results.txt` |
| **IPFS Kubo `v0.43.1`** | Підключено у мережевому режимі (`isRealIpfs = true`, `pinType = recursive`, `CIDv1` перевірено) | `evidence/ipfs/kubo-live-integration.json` |
| **Ручна демонстрація в Sepolia (MetaMask, 2 акаунти)** | 2 кампанії (`#1 PaidOut`: `0.001 ETH` + `0.1 CFR`; `#2 Failed`: повернення `0.0005 ETH`), 10 tx / 11 подій без дублікатів, перевірено негативний сценарій та IPFS | `evidence/e2e/sepolia-manual-demo-results.md`, `evidence/screenshots/manual-sepolia/` |

---

## 8. Документація та докази

- [`docs/architecture.md`](docs/architecture.md) — архітектура, ролі, сценарії, діаграма станів
- [`docs/requirements-checklist.md`](docs/requirements-checklist.md) — фінальна матриця відповідності (22/22 + 2/2)
- [`docs/security-analysis.md`](docs/security-analysis.md) — Reentrancy, Slither, покриття, оптимізації газу
- [`docs/sepolia-deployment-guide.md`](docs/sepolia-deployment-guide.md) — інструкція з розгортання в Sepolia та налаштування IPFS
- [`evidence/`](evidence/) — автентичні логи, JSON-звіти та скріншоти перевірок
- [`HANDOVER.md`](HANDOVER.md) — структура фінального комплекту для оформлення звіту та захисту
