# progress.md — Журнал виконаних робіт CrowdFund dApp

## Етап PZ2-01 — Проєктування та ініціалізація
- [x] Прочитано оригінальну методичку `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` (всі 22 обов'язкові вимоги, додаткові завдання, вимоги до звіту та питання до захисту).
- [x] Перевірено локальне середовище: Node.js `v24.16.0`, npm `11.13.0`, Git `2.52.0`, Python `3.14.5`, Chrome, встановлено `slither-analyzer 0.11.6` та `solc-select 1.2.0` (`solc 0.8.24`) у `.venv-slither`.
- [x] Створено файли постійного контексту: `.gitignore`, `.env.example`, `AGENTS.md`, `PROJECT_CONTEXT.md`, `progress.md`, `docs/architecture.md`, `docs/requirements-checklist.md`, `docs/security-analysis.md`, `README.md`.
- [x] Налаштовано `package.json`, `frontend/package.json`, `tsconfig.json`, `hardhat.config.ts`, `.solcover.js` та встановлено зафіксовані залежності.
- [x] Узгоджено та створено інтерфейси контрактів (`ICreatorRegistry`, `IRewardToken`, `ICrowdfunding`).
- [x] Виконано коміт етапу PZ2-01 (`58bb23b`).

## Етап PZ2-02 — Реалізація (паралельна робота субагентів)
- [x] **Blockchain Agent**: реалізовано `CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol` та ізольовані `contracts/test/VulnerableCrowdfunding.sol`, `ReentrancyAttacker.sol`, `CrowdfundingBaseline.sol`, `CrowdfundingOpt1.sol`.
- [x] **Infrastructure Agent**: реалізовано `ipfs/ipfsService.ts`, `indexer/eventIndexer.ts`, `indexer/server.ts`, `scripts/deploy.ts`, `scripts/demo-local.ts`, `scripts/gas-benchmark.ts`.
- [x] **Frontend Agent**: реалізовано `frontend/index.html`, `frontend/src/style.css`, `frontend/src/config.js`, `frontend/src/errors.js`, `frontend/src/api.js`, `frontend/src/main.js` (успішний `vite build`).
- [x] **Security & QA Agent**: реалізовано 47 тестів смарт-контрактів та атаки (`test/CreatorRegistry.test.ts`, `test/RewardToken.test.ts`, `test/Crowdfunding.test.ts`, `test/ReentrancyAttack.test.ts`).
- [x] Виконано коміт етапу PZ2-02 (`11d9e9c`).

## Етап PZ2-03 — Інтеграція, тестування, безпека та розширена браузерна перевірка
- [x] Виправлено колізію імені `ReentrancyAttacker.target` -> `victimContract` для чистої компіляції TypeChain (`npx tsc --noEmit` — 0 помилок).
- [x] Додано `test/IpfsAndIndexer.test.ts` (5 тестів для IPFS CIDv1, реальних режимів `kubo`/`pinata` та індексатора подій).
- [x] Запущено повний набір тестів: **52/52 пройшли** (`evidence/tests/test-results.txt`).
- [x] Виконано аналіз покриття `solidity-coverage`: **100.00% Lines, 100.00% Stmts, 100.00% Funcs, 98.81% Branches** (`evidence/coverage/coverage-report.txt`).
- [x] Проведено реальний запуск **Slither 0.11.6**: 0 High / 0 Medium / 0 Reentrancy на виробничих контрактах; підтверджено виявлення `reentrancy-eth` на `VulnerableCrowdfunding.sol` (`evidence/slither/`).
- [x] Зібрано газовий звіт та відтворюваний бенчмарк двох оптимізацій «до і після» (`evidence/gas/`).
- [x] Проведено повний локальний CLI E2E-сценарій від 4 акаунтів (`evidence/e2e/demo-local.txt`, `local-e2e-summary.json`).
- [x] Проведено незалежний аудит (`f2bf40f`, `b21c662`) та виправлено невідповідність полів індексатора у фронтенді (`blockTimestamp`, `totalIndexed`).
- [x] Реалізовано та виконано автоматизовані браузерні E2E-тести **Playwright (`e2e/frontend.e2e.ts`)**: **10/10 сценаріїв пройдено** (`pageErrors = 0`, `consoleErrors = 0`), виявлено і виправлено реальний UX-баг скидання поля суми внеску під час event-driven перерендеру у `frontend/src/main.js`, знято 6 реальних скріншотів у `evidence/screenshots/01..06*.png`.

## Етап PZ2-04 (Підготовка) та PZ2-05 (Матеріали звіту і захисту)
- [x] Проведено чесний аудит IPFS і посилено реальні режими `kubo` (fallback `/api/v0/cat` + `docker-compose.ipfs.yml`) та `pinata` (multi-gateway fallback `pinata -> ipfs.io -> dweb.link` + `checkConnectivity()`), додано прозору індикацію `ipfsIsReal` у `/health` та UI.
- [x] Підтверджено сумісність `@nomicfoundation/hardhat-verify 2.1.4` з Etherscan API V2 (`apiKey: string`).
- [x] Виправлено `scripts/deploy.ts` (персистентне збереження профілю deployer у IPFS, експорт `txHashes` та `constructorArgs`, захист від Mainnet `chainId === 1`).
- [x] Створено `scripts/preflight-sepolia.ts` (read-only перевірка `.env`, RPC, `chainId === 11155111`, балансу ETH, IPFS та гігієни секретів; dry-run збережено в `evidence/deploy/sepolia-preflight-dryrun.txt`).
- [x] Створено автономний верифікатор `scripts/verify-sepolia.ts` (читає `deployments/sepolia.json`, верифікує всі 3 контракти на Sepolia Etherscan і зберігає посилання у `evidence/deploy/sepolia-verification.{json,md}`).
- [x] Створено українську документацію: `docs/sepolia-deployment-guide.md`, `docs/report-materials.md` (усі розділи звіту + відповіді на 8 питань захисту), `docs/defense-demo-guide.md` (покроковий сценарій демонстрації).
- [x] Проведено аудит наявної інфраструктури ЛР №1–4 (`hybrid-image-storage`, Docker Desktop `29.9.1`, кешований образ `ipfs/kubo:v0.43.1`, нативний `ipfs.exe v0.43.1`, Chrome `Profile 3` із MetaMask) без зміни файлів і без копіювання секретів.
- [x] Проведено реальну живу інтеграційну перевірку з **IPFS Kubo `v0.43.1`** (`npm run verify:kubo` → `evidence/ipfs/kubo-live-integration.{json,txt}`) та повторний повний прогін **Playwright E2E 10/10** із `IPFS_MODE=kubo` (`IPFS: kubo (мережа)` підтверджено на скріншоті `06-indexer-operation-history.png`).
- [x] Додано підтримку `SEPOLIA_PRIVATE_KEY` (сумісно з `hybrid-image-storage/.env`) + блокування відомих Hardhat-ключів у `scripts/preflight-sepolia.ts`, оновлено `docker-compose.ipfs.yml` на кешований образ `ipfs/kubo:v0.43.1` (порт шлюзу `8088`).
- [x] Виконано публічне розгортання всіх 3 виробничих контрактів у **Ethereum Sepolia (`chainId = 11155111`, блок `12322074`)**: `CreatorRegistry` (`0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e`), `RewardToken` (`0x82837F6Af510246bf61a7B7480FdEc26153aca50`), `Crowdfunding` (`0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7`); фактична вартість `29,787,537,782,617 wei` (`0.000029787537782617 ETH`), залишок `0.033609274128433541 ETH`.
- [x] Усі 3 контракти **успішно верифіковано на Sepolia Etherscan V2** (`npm run verify:sepolia` → `evidence/deploy/sepolia-verification.{json,md}`).
- [x] Проведено on-chain перевірку ролей і зв'язків (`evidence/deploy/sepolia-onchain-check.json`, `allOnChainAssertionsPassed: true`), виправлено вибір read-only RPC для Sepolia у `frontend/src/main.js`, запущено індексатор (`IPFS: kubo (мережа)`) та фронтенд проти Sepolia, знято живі скріншоти (`sepolia-ui-live.png`, `sepolia-indexer-kubo-live.png`).
- [x] **PZ2-05 (Фінальний комплект і підготовка до звіту):**
  - Запущено ізольований Docker-контейнер `crowdfund-ipfs-kubo` (`ipfs/kubo:v0.43.1`) у повному мережевому режимі (21 P2P-пір, `npm run verify:kubo` PASS), індексатор проти Sepolia та фронтенд (`http://127.0.0.1:5173/`).
  - Перевірено актуальні баланси та ролі обох тестових акаунтів Sepolia без розкриття секретів (`Account 1`: `0.033609 ETH`, `Account 2`: `0.046909 ETH`).
  - Проведено аудит повної історії Git на секрети (`0` секретів, `.env` відсутній в історії) та фінальний незалежний аудит відповідності 22+2 вимогам (`PASS`, 0 критичних блокерів).
  - Зафіксовано точне пояснення різниці між попередньою оцінкою (`4.3M gas`) і фактичною витратою в Sepolia (`27.66M gas` через 200M block gas limit та EIP-8037).
  - Сформовано комплект матеріалів для звіту українською мовою в `materials/PZ2_FINAL/` та `HANDOVER.md` (`9f33882`).

## Етап PZ2-06 — Фінальна очистка UI, ручна демонстрація в Sepolia, GitHub і передача матеріалів
- [x] Виконано косметичну очистку та фінальне полірування UI (`91fba56`, `80a025d`): прибрано навчальні підказки й зайвий технічний жаргон, технічні деталі винесено в згортаний блок «Технічна інформація» внизу сторінки та «Технічні деталі» на картках кампаній; підтверджено збіркою `vite build` і прогоном Playwright E2E `10/10` на ізольованих портах.
- [x] Зафіксовано й перевірено через read-only RPC, індексатор і IPFS Kubo повну ручну демонстрацію користувача в **Ethereum Sepolia** через реальний **MetaMask** із двома акаунтами (`CrowdFund Admin` + `CrowdFund Backer`): реєстрація автора «Лабораторія Web3» (блок `12322536`), успішна Кампанія #1 «Розумний сонячний датчик» (`PaidOut`, виплата `0.001 ETH` у блоці `12322883`, винагорода `0.1 CFR` у блоці `12322888`), неуспішна Кампанія #2 «Розумна система очищення води» (`Failed`, повернення `0.0005 ETH` у блоці `12322936`, активний внесок `0 ETH`), негативний сценарій передчасної фіналізації та перегляд IPFS CID (`evidence/e2e/sepolia-manual-demo-results.{json,md}`).
- [x] Відібрано та задокументовано 18 оригінальних скріншотів для звіту (`materials/PZ2_FINAL/screenshots/README.md`) із підписами українською та прив'язкою до вимог методички.
- [x] Актуалізовано всі 22/22 обов'язкові + 2/2 додаткові вимоги, комплект `materials/PZ2_FINAL/` (включно з 5–7 хв сценарієм захисту та відповідями на 8+6 питань), `README.md`, `HANDOVER.md` та створено архів `PZ2_FINAL_HANDOVER.zip` із `SHA256SUMS.txt`.
- [x] Виконано аудит секретів (`0` секретів, `.env` і методичка `.docx` виключені) та публікацію репозиторію на GitHub (`https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp`).
