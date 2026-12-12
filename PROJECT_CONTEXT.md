# PROJECT_CONTEXT.md — Актуальний контекст проєкту CrowdFund dApp

## 1. Загальна інформація
- **Назва проєкту:** CrowdFund dApp
- **Варіант методички:** A — «Краудфандинг із поверненням коштів»
- **Дисципліна:** Технологія блокчейн та машинне навчання (ПЗ № 2)
- **Додаткові завдання (рівно 2):**
  1. Зберігання метаданих кампаній в IPFS із фіксацією лише CID у блокчейні.
  2. Власний мінімальний індексатор подій (історична + жива синхронізація, дедуплікація) та відображення історії операцій у вебінтерфейсі.

## 2. Технологічний стек та версії
- **Node.js:** v24.16.0 (локальне середовище)
- **npm:** 11.13.0
- **Solidity:** `0.8.24` (`evmVersion: "shanghai"`, optimizer enabled `runs: 200`)
- **Hardhat:** v2.x (точна версія зафіксована у `package.json`)
- **OpenZeppelin Contracts:** v5.x (`ERC20`, `AccessControl`, `Pausable`, `ReentrancyGuard`)
- **TypeScript + ethers.js v6** (тести, скрипти розгортання, індексатор, IPFS-модуль)
- **Frontend:** Vite + Vanilla JavaScript + ethers.js v6 (без важких фреймворків)
- **Статичний аналіз:** Slither (`slither-analyzer` в ізольованому `.venv-slither`)
- **Тестові мережі:** Hardhat local (`chainId: 31337`), Ethereum Sepolia (`chainId: 11155111`)

## 3. Архітектура смарт-контрактів
### Виробничі контракти (`contracts/`)
1. **`CreatorRegistry.sol`** (`ICreatorRegistry`):
   - Реєстр авторів кампаній (`struct CreatorProfile` + `mapping(address => CreatorProfile)` + масив адрес для пагінації `getCreators(offset, limit)`).
   - Ролі: `DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`.
   - Аварійна зупинка (`Pausable`).
2. **`RewardToken.sol`** (`IRewardToken`):
   - ERC-20 токен винагород `CrowdFund Reward (CFR)` на базі OpenZeppelin `ERC20`, `AccessControl`, `Pausable`.
   - Роль `MINTER_ROLE` надається виключно контракту `Crowdfunding`.
3. **`Crowdfunding.sol`** (`ICrowdfunding`):
   - Головний контракт управління кампаніями, внесками, фіналізацією, виведенням коштів автором, поверненням внесків та нарахуванням ERC-20 винагород.
   - Взаємодіє з `CreatorRegistry` через `ICreatorRegistry` та з `RewardToken` через `IRewardToken`.
   - Стани кампанії (`CampaignState`): `Active` -> `Successful` -> `PaidOut`, або `Active` -> `Failed`.
   - Лише CID метаданих IPFS зберігається у блокчейні (`metadataCid`).
   - Пагінація `getCampaigns(offset, limit)` із жорстким обмеженням `MAX_PAGE_SIZE = 50`.
   - Pull Payments + CEI + `ReentrancyGuard` + `Pausable`.

### Ізольовані демонстраційні контракти (`contracts/test/`)
- **`VulnerableCrowdfunding.sol`** — навмисно вразлива копія механізму `claimRefund` (відправка ETH до обнулення балансу, без `ReentrancyGuard`). Виключена з публічного деплою.
- **`ReentrancyAttacker.sol`** — контракт-атакувальник для локального тесту успішної атаки на вразливу версію та відбитої атаки на виправлену версію.

## 4. Інфраструктура додаткових завдань
- **`ipfs/`**: детермінований розрахунок специфікаційного IPFS CIDv1 (`bafkrei...`, raw codec + SHA-256 multihash + base32), підтримка реальних режимів `pinata` (Pinata REST API + multi-gateway fallback `gateway.pinata.cloud` -> `ipfs.io` -> `dweb.link`) і `kubo` (локальний IPFS Kubo через `docker-compose.ipfs.yml` + `/api/v0/cat` fallback), а також офлайн-режиму `local` (`.ipfs-store/`) виключно для локального тестування без мережі.
- **`indexer/`**: мінімальний HTTP-сервіс на Node.js/TypeScript, що індексує історичні та нові події трьох контрактів із дедуплікацією за `${txHash}:${logIndex}` без зайвої СУБД (in-memory + JSON-чекпоінт) та віддає API `/api/events`, `/api/ipfs`, `/ipfs/:cid`, `/health` (з полем `ipfsIsReal`).

## 5. Команди запуску
- `npm run compile` — компіляція смарт-контрактів
- `npm test` — запуск 52 модульних та інтеграційних тестів
- `npm run coverage` — звіт про покриття рядків та гілок
- `npm run gas-report` — газовий звіт по функціях
- `npm run gas:benchmark` — відтворюваний бенчмарк оптимізацій «до і після»
- `npm run slither` — статичний аналіз виробничих контрактів
- `npm run test:e2e:browser` — автоматизований браузерний E2E-набір Playwright (10 сценаріїв у Chrome)
- `npm run node` — запуск локальної мережі Hardhat
- `npm run deploy:local` — локальне розгортання з експортом конфігурації
- `npm run preflight:sepolia` — read-only перевірка готовності до розгортання в Sepolia
- `npm run deploy:sepolia` — розгортання виробничих контрактів у Sepolia
- `npm run verify:sepolia` — автономна верифікація в Sepolia Etherscan V2
- `npm run indexer` — запуск індексатора подій та IPFS-шлюзу
- `npm run frontend:dev` — запуск вебінтерфейсу Vite
- `npm run demo:local` — консольний локальний E2E-сценарій від 4 акаунтів

## 6. Розгортання в Ethereum Sepolia (`chainId: 11155111`, блок `12322074`) та GitHub
- **Публічний репозиторій GitHub:** https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp
- **`CreatorRegistry`:** `0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e` (верифіковано в Etherscan V2)
- **`RewardToken` (`CFR`):** `0x82837F6Af510246bf61a7B7480FdEc26153aca50` (верифіковано в Etherscan V2)
- **`Crowdfunding`:** `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` (верифіковано в Etherscan V2)
- **Ручна демонстрація в Sepolia (2 акаунти MetaMask):** 2 кампанії (`#1` «Розумний сонячний датчик» — `PaidOut`, `0.001 ETH` + `0.1 CFR`; `#2` «Розумна система очищення води» — `Failed`, повернення `0.0005 ETH`, баланс контракту `0.0 ETH`), 10 tx / 11 індексованих подій.
- Повні докази: `deployments/sepolia.json`, `evidence/deploy/sepolia-verification.md`, `evidence/e2e/sepolia-manual-demo-results.{json,md}`.

## 7. Прийняті обмеження
- Не виконувати транзакцій у Ethereum Mainnet.
- Не зберігати приватні ключі в коді або репозиторії.
- Не реалізовувати додаткові завдання, окрім обраних двох (IPFS + індексатор подій).
