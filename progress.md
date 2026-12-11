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

## Етап PZ2-03 — Інтеграція, тестування та безпека
- [x] Виправлено колізію імені `ReentrancyAttacker.target` -> `victimContract` для чистої компіляції TypeChain (`npx tsc --noEmit` — 0 помилок).
- [x] Додано `test/IpfsAndIndexer.test.ts` (4 тести для IPFS CIDv1 та індексатора подій).
- [x] Запущено повний набір тестів: **51/51 пройшли** (`evidence/tests/test-results.txt`).
- [x] Виконано аналіз покриття `solidity-coverage`: **100.00% Lines, 100.00% Stmts, 100.00% Funcs, 98.81% Branches** (`evidence/coverage/coverage-report.txt`).
- [x] Проведено реальний запуск **Slither 0.11.6**: 0 High / 0 Medium / 0 Reentrancy на виробничих контрактах; підтверджено виявлення `reentrancy-eth` на `VulnerableCrowdfunding.sol` (`evidence/slither/`).
- [x] Зібрано газовий звіт та відтворюваний бенчмарк двох оптимізацій «до і після» (`evidence/gas/`).
- [x] Проведено повний локальний E2E-сценарій на живій ноді Hardhat (`localhost:8545`) від 4 акаунтів (Admin, Creator, Backer 1, Backer 2) + живий індексатор (`localhost:4000`) + IPFS-шлюз + вебінтерфейс (`localhost:5173`) та знято реальний скріншот (`evidence/screenshots/ui-campaigns-live.png`).
- [x] Проведено незалежний аудит (`Independent Reviewer`), виправлено обидва знайдені зауваження інтеграції фронтенду (`blockTimestamp`, `totalIndexed`) та мінорні зауваження, виконано фінальну верифікацію та коміт локального релізу.

## Етап PZ2-04 — Публічне розгортання (Sepolia)
- [ ] Очікує надання користувачем тестового ключа (`DEPLOYER_PRIVATE_KEY`), `ETHERSCAN_API_KEY`, RPC-конфігурації та тестового Sepolia ETH (після погодження).
