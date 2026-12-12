# HANDOVER.md — Передача проєкту CrowdFund dApp (Практичне заняття № 2)

Цей документ фіксує повний стан репозиторію **`crowdfunding-dapp`** (варіант **A — Краудфандинг із поверненням коштів**, 2 додаткові завдання: **IPFS** + **Індексатор подій**), призначення всіх файлів проєкту й підсумкового комплекту `materials/PZ2_FINAL/`, статус виконаних і залишкових ручних кроків, результати аудиту секретів, готовність до `git push` та інструкції для фінального оформлення звіту DOCX після надання зразка.

---

## 1. Статус етапів проєкту

| Етап | Назва | Статус | Ключові перевірені результати |
|---|---|---|---|
| **PZ2-01** | Проєктування та ініціалізація | **Завершено** (`58bb23b`) | Архітектура, 5 ролей, 8 сценаріїв, 3 інтерфейси (`contracts/interfaces/`), Hardhat + OpenZeppelin v5 + Slither `.venv-slither`. |
| **PZ2-02** | Реалізація контрактів, IPFS, індексатора та UI | **Завершено** (`11d9e9c`) | `CreatorRegistry`, `RewardToken`, `Crowdfunding`, ізольовані контракти тестів/атаки, `ipfsService.ts`, `eventIndexer.ts`, `server.ts`, Vite UI. |
| **PZ2-03** | Тести, покриття, Slither, газ, E2E та рев'ю | **Завершено** (`f2bf40f`, `b21c662`, `47adbb2`) | **52/52** Hardhat тестів; **10/10** Playwright E2E (`pageErrors=0`, `consoleErrors=0`); **100% Stmts / 98.81% Branch / 100% Funcs / 100% Lines**; **Slither 0.11.6** (`0 High / 0 Medium`); бенчмарк 2 газових оптимізацій (до `−41.69%`). |
| **PZ2-04 (Деплой і верифікація Sepolia + Kubo)** | Живий IPFS Kubo `v0.43.1`, розгортання та верифікація в Ethereum Sepolia | **Завершено** (`7a7ec4b`, `1def796`, `0f27679`) | Живий Kubo `v0.43.1` (`21` P2P-пір, `pinType=recursive`); розгорнуто 3 контракти у Sepolia (блок `12322074`, витрата `0.000029787537782617 ETH`, `allOnChainAssertionsPassed: true`); **3/3 контракти верифіковані на Sepolia Etherscan V2**; живий UI + індексатор проти Sepolia. |
| **PZ2-05 (Звітні матеріали)** | Самодостатній український комплект звіту `materials/PZ2_FINAL/` та `HANDOVER.md` | **Завершено** | Усі 6 розділів звіту + 11 автентичних скріншотів + опис скріншотів + повний посібник передачі. |
| **Залишкові ручні кроки користувача** | 1) Скріншоти 3 сторінок Sepolia Etherscan `#code` (через Cloudflare); 2) Ручний інтерактивний прогін MetaMask у Chrome `Profile 3` на Sepolia (2 акаунти); 3) За бажанням — термінальні скріншоти CLI; 4) Верстка фінального `.docx` за зразком викладача | **Очікує дій користувача** | Покроковий план у `materials/PZ2_FINAL/06-defense-and-qa.md` і `materials/PZ2_FINAL/screenshots/README.md`. Код проєкту заморожено і повністю готовий. |

---

## 2. Повний перелік файлів підсумкового комплекту звіту (`materials/PZ2_FINAL/`)

> **Застереження:** оригінальна методичка `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` залишена **повністю незмінною**. DOCX-файл навмисно не генерувався до надання зразка оформлення.

| Файл | Призначення |
|---|---|
| `materials/PZ2_FINAL/01-architecture-and-requirements.md` | Титульна інформація, мета, 8 користувацьких сценаріїв, актуальна архітектура (`provider.getLogs` 2000-блокові чанки, `PAUSER_ROLE` vs `DEFAULT_ADMIN_ROLE`, `_campaigns`/`_contributions`/`_rewardClaimed`/`_creators`), діаграми Mermaid, таблиця 5 ролей і повна матриця відповідності `M01–M22` + `A01–A02`. |
| `materials/PZ2_FINAL/02-contracts-and-code.md` | Детальний опис `CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol` та `contracts/interfaces/*.sol`, повні таблиці публічних функцій, ключові фрагменти вихідного коду (`struct Campaign`, `withdrawFunds`, `claimRefund`, `claimReward`, `getCampaigns`, `Pausable`) із точними номерами рядків. |
| `materials/PZ2_FINAL/03-security-tests-coverage-slither.md` | Атака Reentrancy (`VulnerableCrowdfunding` vs `Crowdfunding`, `ReentrancyAttacker`, 3.0 ETH жертви), результати 52/52 Hardhat + 10/10 Playwright E2E + CLI E2E, покриття `solidity-coverage` (`100% / 98.81% / 100% / 100%`), повний звіт Slither 0.11.6 (0 High / 0 Medium + розбір 7 зауважень + контрольний запуск на вразливому контракті). |
| `materials/PZ2_FINAL/04-gas-and-sepolia-deployment.md` | Таблиця `hardhat-gas-reporter`, таблиця 2 оптимізацій газу «до і після», адреси та посилання 3 верифікованих контрактів Sepolia Etherscan V2, усі 4 tx hashes, `constructorArgs`, `allOnChainAssertionsPassed: true` і точне технічне пояснення розбіжності оцінки (`4.3M gas`) vs факту (`27,664,479 gas` у Sepolia через EIP-8037 Glamsterdam та динамічний priority fee). |
| `materials/PZ2_FINAL/05-additional-tasks-ipfs-indexer.md` | Детальний опис Додаткового завдання № 1 (**IPFS** + жива перевірка Kubo `v0.43.1`, 21 P2P-пір, `bafkreih65rnvi5ex7azigo3bp4uz2ftnjeu4jd7hacun4mvryerc36army`, `pinType=recursive`) та Додаткового завдання № 2 (**Індексатор подій** + жива робота проти Sepolia та `0` дублікатів). |
| `materials/PZ2_FINAL/06-defense-and-qa.md` | Короткий 7-кроковий інтерактивний сценарій для Sepolia + MetaMask у Chrome `Profile 3` (2 реальні акаунти, `0.001 / 0.0005 ETH`, дедлайн `2 хв`), перелік 11 наявних vs ручних скріншотів, підсумкові висновки та розгорнуті відповіді на всі 8 питань методички. |
| `materials/PZ2_FINAL/screenshots/README.md` | Каталог усіх 11 скопійованих автентичних скріншотів та точні назви файлів для ручних скріншотів Etherscan / термінала / Sepolia MetaMask. |
| `materials/PZ2_FINAL/screenshots/*.png` (11 файлів) | Автентичні скріншоти Playwright E2E (`01..06`), HTML-покриття (`coverage-contracts-html.png`, `coverage-html-report.png`), живого Sepolia UI + індексатора Kubo (`sepolia-ui-live.png`, `sepolia-indexer-kubo-live.png`) та локального каталогу (`ui-campaigns-live.png`). |

---

## 3. Повний перелік файлів проєкту та їхнє призначення

### 3.1. Корінь репозиторію та конфігурація
- `AGENTS.md` — правила роботи агентів, вимоги якості та обмеження безпеки.
- `PROJECT_CONTEXT.md` — актуальний стек, архітектура, команди та адреси Sepolia.
- `progress.md` — хронологічний журнал усіх виконаних етапів (`PZ2-01`–`PZ2-05`).
- `README.md` — інструкція зі встановлення, тестування, запуску індексатора, IPFS Kubo, фронтенду та деплою.
- `HANDOVER.md` — цей файл передачі проєкту.
- `package.json` / `package-lock.json` — npm-скрипти та зафіксовані залежності кореневого проєкту.
- `tsconfig.json` — конфігурація TypeScript (`npx tsc --noEmit`).
- `hardhat.config.ts` — конфігурація Hardhat (`solc 0.8.24`, `shanghai`, optimizer `runs: 200`, мережі `hardhat`/`localhost`/`sepolia`, `hardhat-verify` Etherscan V2, `hardhat-gas-reporter`).
- `.solcover.js` — конфігурація `solidity-coverage` (виключення навчальних `contracts/test/`).
- `docker-compose.ipfs.yml` — запуск локального вузла **IPFS Kubo `v0.43.1`** (`crowdfund-ipfs-kubo`, RPC `:5001`, шлюз `:8088`).
- `.env.example` — шаблон змінних середовища без секретів (підтримує `DEPLOYER_PRIVATE_KEY` / `SEPOLIA_PRIVATE_KEY`, `SEPOLIA_RPC_URL`, `ETHERSCAN_API_KEY`, `IPFS_MODE`, `PINATA_JWT`).
- `.gitignore` — виключає `.env`, `node_modules/`, `artifacts/`, `cache/`, `typechain-types/`, `coverage/`, `.venv-slither/`, `.ipfs-store/`, `.indexer-state.json`.

### 3.2. Смарт-контракти (`contracts/`)
- `contracts/interfaces/ICreatorRegistry.sol` — інтерфейс реєстру авторів.
- `contracts/interfaces/IRewardToken.sol` — інтерфейс ERC-20 токена винагород (`CFR`).
- `contracts/interfaces/ICrowdfunding.sol` — інтерфейс головного контракту краудфандингу.
- `contracts/CreatorRegistry.sol` — виробничий реєстр авторів (`AccessControl`, `Pausable`, пагінація).
- `contracts/RewardToken.sol` — виробничий ERC-20 токен `CrowdFund Reward (CFR)`.
- `contracts/Crowdfunding.sol` — головний виробничий контракт (Pull Payments, CEI, `ReentrancyGuard`, `Pausable`, упакована `struct Campaign`).
- `contracts/test/VulnerableCrowdfunding.sol` — ізольована навмисно вразлива версія `claimRefund` (виключена з деплою).
- `contracts/test/ReentrancyAttacker.sol` — навчальний контракт-атакувальник для тестів Reentrancy.
- `contracts/test/CrowdfundingBaseline.sol` — еталонна неоптимізована версія для газового бенчмарка.
- `contracts/test/CrowdfundingOpt1.sol` — проміжна версія після Оптимізації № 1 (Storage Struct Packing) для газового бенчмарка.

### 3.3. Інфраструктура додаткових завдань та скрипти (`ipfs/`, `indexer/`, `scripts/`, `deployments/`)
- `ipfs/ipfsService.ts` — канонічна серіалізація JSON, специфікаційний `CIDv1` (`bafkrei...`), перевірка цілісності та режими `kubo`, `pinata`, `local`.
- `indexer/eventIndexer.ts` — індексатор 12 подій (`provider.getLogs` чанками по `2000` блоків, live polling, дедуплікація `${txHash}:${logIndex}`, JSON-чекпоінт).
- `indexer/server.ts` — HTTP REST API (`/health`, `/api/events`, `/api/ipfs`, `/ipfs/:cid`).
- `scripts/deploy.ts` — параметризоване розгортання 3 виробничих контрактів + експорт конфігурації у `deployments/<network>.json` і `frontend/public/deployments.json` (захист від Mainnet `chainId === 1`).
- `scripts/preflight-sepolia.ts` — read-only перевірка готовності до Sepolia (RPC, баланс, IPFS, гігієна секретів).
- `scripts/verify-sepolia.ts` — автономна верифікація 3 контрактів у Sepolia Etherscan V2.
- `scripts/verify-kubo-integration.ts` — жива інтеграційна перевірка реального IPFS Kubo `v0.43.1`.
- `scripts/gas-benchmark.ts` — відтворюваний бенчмарк `CrowdfundingBaseline` → `CrowdfundingOpt1` → `Crowdfunding`.
- `scripts/demo-local.ts` — консольний локальний E2E-прогін від 4 акаунтів.
- `deployments/localhost.json`, `deployments/sepolia.json` — збережені адреси, ABI, `deployBlock`, `txHashes`, `constructorArgs`.

### 3.4. Вебінтерфейс (`frontend/`)
- `frontend/index.html`, `frontend/src/style.css`, `frontend/vite.config.js`, `frontend/package.json`, `frontend/package-lock.json` — структура, стилі та збірка Vite.
- `frontend/public/deployments.json` — актуальна конфігурація мережі для фронтенду (наразі налаштована на **Sepolia `11155111`**).
- `frontend/src/config.js` — параметри мереж, ABI-хелпери та форматування.
- `frontend/src/errors.js` — декодування всіх Custom Errors Solidity, OpenZeppelin і MetaMask українською мовою без сирого hex.
- `frontend/src/api.js` — клієнт HTTP API індексатора та IPFS-шлюзу.
- `frontend/src/main.js` — логіка UI: MetaMask (`eth_requestAccounts`, `accountsChanged`, `chainChanged`, перемикання мережі), read-only RPC для Sepolia, створення кампаній із IPFS, внески, фіналізація, pull-виплати/повернення, `CFR`-винагороди, адмін-панель, пауза та вкладка «Історія операцій».

### 3.5. Тести (`test/`, `e2e/`), документація (`docs/`) та докази (`evidence/`)
- `test/CreatorRegistry.test.ts` (13 тестів), `test/RewardToken.test.ts` (8), `test/Crowdfunding.test.ts` (24), `test/ReentrancyAttack.test.ts` (2), `test/IpfsAndIndexer.test.ts` (5) — разом **52/52** тести.
- `e2e/frontend.e2e.ts` — **10/10** браузерних E2E-сценаріїв Playwright у реальному Chrome із `IPFS_MODE=kubo`.
- `docs/architecture.md`, `docs/security-analysis.md`, `docs/requirements-checklist.md`, `docs/sepolia-deployment-guide.md`, `docs/report-materials.md`, `docs/defense-demo-guide.md` — робоча технічна документація проєкту.
- `evidence/` — повний архів автентичних доказів (`tests/`, `coverage/`, `slither/`, `gas/`, `deploy/`, `ipfs/`, `indexer/`, `e2e/`, `screenshots/`).

---

## 4. Аудит секретів та готовність до `git push`

- **Перевірка Git-історії (`git log --all --full-history -- .env`):** файл `.env` **ніколи не комітився** (`0` записів у всій історії).
- **Перевірка відстежуваних файлів (`git grep` на шаблони `PRIVATE_KEY`, `PINATA_JWT`, `ETHERSCAN_API_KEY`):** **`0` знайдених секретів**.
- **Стан віддаленого репозиторію (`git remote -v`):** віддалений `origin` наразі не підключено; локальна гілка має чисту історію комітів (`58bb23b` → `0f27679`).
- **Готовність до `git push`:** репозиторій готовий до фінального локального коміту комплекту `materials/PZ2_FINAL/` та `HANDOVER.md`, а також до `git push` **після явного дозволу користувача** та надання URL віддаленого репозиторію (GitHub / GitLab).

---

## 5. Інструкція для фінального оформлення DOCX після надання зразка

Коли користувач надасть зразок оформлення звіту (`.docx` або вимоги до титульної сторінки, шрифтів, інтервалів і нумерації):
1. **Не змінювати вихідний код** (`contracts/`, `frontend/`, `scripts/`, `ipfs/`, `indexer/`, `test/`, `e2e/`) — кодова база повністю заморожена та перевірена.
2. **Зібрати ручні скріншоти** (за бажанням/вимогою викладача) у `materials/PZ2_FINAL/screenshots/` згідно з `materials/PZ2_FINAL/screenshots/README.md`:
   - 3 сторінки верифікованих контрактів на Sepolia Etherscan (`etherscan-01..03-*.png`);
   - 7 скріншотів ручного MetaMask-сценарію у Sepolia на Chrome `Profile 3` (`sepolia-01..07-*.png` за таблицею у `06-defense-and-qa.md`);
   - опціонально 3 термінальні скріншоти (`terminal-01..03-*.png`).
3. **Скомпонувати `.docx` послідовно з 6 файлів `materials/PZ2_FINAL/01..06-*.md`:**
   - застосувати стилі заголовків, шрифт (напр. Times New Roman 14pt, інтервал 1.5), поля сторінки та колонтитули з наданого зразка;
   - відрендерити 2 діаграми Mermaid із `01-architecture-and-requirements.md` у PNG високої роздільності та вставити як рисунки;
   - вставити всі скріншоти з `materials/PZ2_FINAL/screenshots/` із наскрізною нумерацією рисунків і підписами;
   - додати фактичне публічне посилання на репозиторій (у Розділ 1.1) після виконання `git push`;
   - оновити статуси пунктів `M17` і `M21` у таблиці самоперевірки (`01-architecture-and-requirements.md`) після завершення ручного прогону MetaMask у Sepolia та додавання скріншотів Etherscan.
