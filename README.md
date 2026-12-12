# CrowdFund dApp

Децентралізований застосунок краудфандингу із поверненням коштів та ERC-20 винагородами вкладників.  
Виконано в межах Практичного заняття № 2 з дисципліни «Технологія блокчейн та машинне навчання» (**варіант A — Краудфандинг із поверненням коштів**).

## Архітектура та функціональність
- **3 виробничі смарт-контракти (взаємодія через інтерфейси):**
  - `CreatorRegistry.sol` (`ICreatorRegistry`) — реєстр авторів кампаній, рольова модель (`DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`), пагінація `getCreators`, аварійна пауза.
  - `RewardToken.sol` (`IRewardToken`) — ERC-20 токен винагород `CrowdFund Reward (CFR)`, карбування лише через `MINTER_ROLE` контракту `Crowdfunding`.
  - `Crowdfunding.sol` (`ICrowdfunding`) — створення кампаній, внески ETH, дедлайни та цільова сума, фіналізація, pull-виплати автору (`withdrawFunds`) та повернення вкладникам (`claimRefund`), отримання ERC-20 винагород (`claimReward`), пагінація `getCampaigns`, CEI + `ReentrancyGuard` + `Pausable`.
- **Ізольована демонстрація безпеки:** `contracts/test/VulnerableCrowdfunding.sol` та `contracts/test/ReentrancyAttacker.sol` (виключені з деплою, лише для локальних тестів).
- **Додаткове завдання № 1 (IPFS):** `ipfs/ipfsService.ts` підтримує реальне IPFS-сховище (`IPFS_MODE=pinata` для публічного пінінгу з fallback-шлюзами `ipfs.io`/`dweb.link` та `IPFS_MODE=kubo` через `docker-compose.ipfs.yml` із fallback `/api/v0/cat`), а також офлайн CIDv1-сховище (`IPFS_MODE=local`) для ізольованих локальних тестів. У блокчейні зберігається лише `CID`.
- **Додаткове завдання № 2 (Індексатор подій):** `indexer/` — мінімальний індексатор подій із історичним backfill, живим опитуванням, дедуплікацією `${txHash}:${logIndex}` та відображенням історії операцій у вебінтерфейсі.

## Вимоги до середовища
- Node.js >= 20 (протестовано на v24.16.0)
- npm >= 10
- Google Chrome або Edge (для Playwright E2E та MetaMask)
- MetaMask (для інтерактивної роботи у браузері)
- Python 3 (для статичного аналізатора Slither)
- Docker Desktop *(опціонально — для запуску локального вузла IPFS Kubo через `docker-compose.ipfs.yml`)*

## Встановлення та локальна перевірка

```bash
# 1. Встановлення залежностей (корінь та фронтенд)
npm install
npm --prefix frontend install

# 2. Створити файл .env за зразком (для локальної роботи ключі не потрібні)
cp .env.example .env

# 3. Компіляція смарт-контрактів
npm run compile

# 4. Запуск усіх модульних та інтеграційних тестів (52 тести)
npm test

# 5. Покриття коду (100.00% Lines / 98.81% Branches)
npm run coverage

# 6. Звіт про витрати газу та бенчмарк оптимізацій «до і після»
npm run gas-report
npm run gas:benchmark

# 7. Статичний аналіз Slither
npm run slither

# 8. Жива перевірка інтеграції з реальним IPFS Kubo (після запуску Kubo на 5001/8088)
npm run verify:kubo

# 9. Автоматизовані браузерні E2E-тести (Playwright + жива нода Hardhat + індексатор + Vite, 10 сценаріїв)
npm run test:e2e:browser
```

## Локальний запуск повного стеку (блокчейн + індексатор/IPFS + вебінтерфейс)

Відкрийте 3 термінали:

```bash
# Термінал 1 — локальна мережа Hardhat (chainId 31337)
npm run node

# (Опціонально) Запустити реальний локальний вузол IPFS Kubo замість офлайн-сховища:
# docker compose -f docker-compose.ipfs.yml up -d
# та встановити IPFS_MODE=kubo у .env

# Термінал 2 — локальне розгортання контрактів + запуск індексатора та IPFS-шлюзу
npm run deploy:local
npm run indexer

# Термінал 3 — вебінтерфейс (Vite, http://127.0.0.1:5173)
npm run frontend:dev
```

## Автоматичний консольний E2E-сценарій від 4 акаунтів
```bash
npm run demo:local
```

## Розгортання та верифікація в Ethereum Sepolia (етап PZ2-04 — виконано)
Усі три виробничі контракти розгорнуто у **Sepolia (`chainId: 11155111`, блок `12322074`)** та верифіковано в **Sepolia Etherscan V2**:
- **`CreatorRegistry`:** `0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e` — https://sepolia.etherscan.io/address/0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e#code
- **`RewardToken` (`CFR`):** `0x82837F6Af510246bf61a7B7480FdEc26153aca50` — https://sepolia.etherscan.io/address/0x82837F6Af510246bf61a7B7480FdEc26153aca50#code
- **`Crowdfunding`:** `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` — https://sepolia.etherscan.io/address/0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7#code

Детальна покрокова інструкція для відтворення: **`docs/sepolia-deployment-guide.md`**.

```bash
# 1. Заповніть .env (SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY, ETHERSCAN_API_KEY, IPFS_MODE=pinata + PINATA_JWT)
# 2. Перевірте готовність оточення (read-only, 0 транзакцій):
npm run preflight:sepolia

# 3. Розгорніть 3 виробничі контракти в Sepolia (автоматично експортує ABI та запускає верифікацію):
npm run deploy:sepolia

# 4. За потреби повторно виконайте автономну верифікацію Etherscan V2:
npm run verify:sepolia

# 5. Запустіть індексатор та фронтенд для мережі Sepolia:
# PowerShell: $env:DEPLOYMENTS_FILE="deployments/sepolia.json"; npm run indexer
# Bash:       DEPLOYMENTS_FILE=deployments/sepolia.json npm run indexer
npm run frontend:dev
```

## Документація, матеріали звіту та докази
- Архітектура, ролі, сценарії, діаграма станів: `docs/architecture.md`
- Матриця вимог методички (22 + 2): `docs/requirements-checklist.md`
- Аналіз безпеки, атака, Slither та газ: `docs/security-analysis.md`
- Покроковий гід розгортання в Sepolia та налаштування реального IPFS: `docs/sepolia-deployment-guide.md`
- Готові матеріали для звіту (українською) та відповіді на 8 питань захисту: `docs/report-materials.md`
- Покрокова інструкція демонстрації на захисті: `docs/defense-demo-guide.md`
- Зібрані докази (логи тестів, покриття, Slither, газ, E2E, скріншоти): `evidence/`
