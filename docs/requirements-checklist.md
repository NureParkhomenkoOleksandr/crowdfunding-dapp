# Матриця відповідності вимогам методички (ПЗ № 2)

Джерело вимог: `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` (варіант **A — Краудфандинг із поверненням коштів**).

## Обов'язкові вимоги (22 пункти)

| ID | Категорія | Вимога методички | Статус | Докази / Артефакти |
|---|---|---|---|---|
| M01 | Проєктування і контракти | Опис ролей, користувацькі сценарії (6–10), діаграма станів головного контракту | Виконано | `docs/architecture.md`, `docs/report-materials.md` (5 ролей, 8 сценаріїв, діаграма станів Mermaid, таблиця функцій) |
| M02 | Проєктування і контракти | Три контракти, які взаємодіють через інтерфейси; один реалізує ERC-20 | Виконано | `contracts/CreatorRegistry.sol`, `contracts/RewardToken.sol`, `contracts/Crowdfunding.sol`, `contracts/interfaces/*.sol` |
| M03 | Проєктування і контракти | Рольова модель щонайменше з трьома ролями | Виконано | `DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`, `MINTER_ROLE` + динамічна роль Вкладника (`docs/architecture.md`) |
| M04 | Проєктування і контракти | Структуровані дані (`struct` + `mapping`) і функції читання з пагінацією | Виконано | `Crowdfunding.getCampaigns(offset, limit)`, `CreatorRegistry.getCreators(offset, limit)` (`MAX_PAGE_SIZE = 50`) |
| M05 | Проєктування і контракти | Приймання і розподіл коштів за схемою pull payments | Виконано | `Crowdfunding.withdrawFunds()`, `Crowdfunding.claimRefund()`, `claimReward()` |
| M06 | Проєктування і контракти | Логіка, що спрацьовує за умовою: дедлайн і поріг суми | Виконано | `contribute()` (`block.timestamp < deadline`), `finalizeCampaign()` (`block.timestamp >= deadline`, `totalRaised >= goal`) |
| M07 | Проєктування і контракти | Події для всіх змін стану, власні помилки, коментарі NatSpec | Виконано | Усі 3 виробничі контракти + інтерфейси (0 текстових `require`, повний NatSpec) |
| M08 | Проєктування і контракти | Аварійна зупинка критичних функцій (`Pausable`) | Виконано | `pause()` / `unpause()` + `whenNotPaused` у `Crowdfunding`, `CreatorRegistry`, `RewardToken` |
| M09 | Безпека і тести | Вразлива версія функції, контракт-атакувальник, тест успішної атаки та тест відбитої атаки | Виконано | `contracts/test/VulnerableCrowdfunding.sol`, `contracts/test/ReentrancyAttacker.sol`, `test/ReentrancyAttack.test.ts`, `evidence/tests/test-results.txt` |
| M10 | Безпека і тести | Не менше 25 автоматичних тестів | Виконано | **52 пройдені unit/integration тести** + **10/10 Playwright browser E2E** (`evidence/tests/test-results.txt`, `evidence/e2e/playwright-e2e-results.txt`) |
| M11 | Безпека і тести | Покриття рядків і гілок не нижче 90 %; звіт про покриття наведено у звіті | Виконано | **100.00% Lines, 98.81% Branches** (`evidence/coverage/coverage-report.txt`, `docs/security-analysis.md`) |
| M12 | Безпека і тести | Тести з керуванням часом локальної мережі та тести на всі випадки відмови | Виконано | `time.increaseTo` / `setNextBlockTimestamp` (`deadline - 1`, `deadline`, `deadline + 60`) та всі custom errors у `test/*.test.ts` |
| M13 | Безпека і тести | Звіт Slither із поясненням до кожного зауваження | Виконано | `evidence/slither/slither-production.{txt,json}`, `evidence/slither/slither-vulnerable.{txt,json}`, розбір усіх 7 зауважень у `docs/security-analysis.md` |
| M14 | Газ і розгортання | Звіт про газ по функціях | Виконано | `evidence/gas/hardhat-gas-report.txt`, `docs/security-analysis.md` |
| M15 | Газ і розгортання | Щонайменше дві реальні оптимізації газу з таблицею «до і після» | Виконано | `scripts/gas-benchmark.ts`, `evidence/gas/gas-optimization-comparison.{md,json}`, `docs/security-analysis.md` |
| M16 | Газ і розгортання | Параметризований скрипт розгортання; контракти розгорнуті локально і в Sepolia | Частково (локально виконано; Sepolia підготовлено, очікує реквізитів PZ2-04) | `scripts/deploy.ts`, `scripts/preflight-sepolia.ts`, `docs/sepolia-deployment-guide.md`, `evidence/deploy/localhost-deployment.json`, `evidence/deploy/sepolia-preflight-dryrun.txt` |
| M17 | Газ і розгортання | Адреси контрактів і посилання на верифікований код наведені у звіті | Очікує PZ2-04 (Sepolia) | Автономний верифікатор `scripts/verify-sepolia.ts` (Etherscan V2) готовий; локальні адреси зафіксовані у `evidence/deploy/` |
| M18 | Застосунок | Підключення MetaMask і перевірка мережі | Виконано | `frontend/src/main.js`, `frontend/src/config.js`, перевірено в `e2e/frontend.e2e.ts` (T01–T02), `evidence/screenshots/01-wrong-network-banner.png` |
| M19 | Застосунок | Читання стану, надсилання транзакцій із відображенням статусу, реакція на події | Виконано | `frontend/src/main.js`, перевірено в `e2e/frontend.e2e.ts` (T03–T09), `evidence/screenshots/02..05*.png` |
| M20 | Застосунок | Зрозумілі повідомлення про помилки (декодування Custom Errors) | Виконано | `frontend/src/errors.js`, перевірено в `e2e/frontend.e2e.ts` (T06, 0 raw hex), `evidence/screenshots/04-error-decoding-uk.png` |
| M21 | Застосунок | Повний сценарій продемонстровано від імені двох різних акаунтів | Виконано локально (4 акаунти в CLI та Playwright Chrome); MetaMask-прогін у Sepolia — після PZ2-04 | `scripts/demo-local.ts`, `e2e/frontend.e2e.ts` (10/10 PASS), `evidence/e2e/local-e2e-summary.json`, `evidence/e2e/playwright-e2e-results.txt`, `evidence/screenshots/` |
| M22 | Застосунок | `README.md`, `.env.example`; ключів у репозиторії немає | Виконано | `README.md`, `.env.example`, `.gitignore`, автоматична перевірка гігієни секретів у `scripts/preflight-sepolia.ts` |

## Додаткові завдання (обрано рівно 2)

| ID | Вимога методички | Статус | Докази / Артефакти |
|---|---|---|---|
| A01 | Файли або метадані в IPFS, у контракті зберігається лише їхній ідентифікатор (CID) | Реалізовано повністю (підтримка реальних `pinata` та `kubo` + `docker-compose.ipfs.yml`; локальне тестування проведено в офлайн-режимі `local` CIDv1, підключення реального `pinata`/`kubo` очікує налаштування користувача в PZ2-04) | `ipfs/ipfsService.ts` (CIDv1 `bafkrei...`, Kubo `/api/v0/cat` fallback, Pinata multi-gateway fallback, `checkConnectivity()`), `docker-compose.ipfs.yml`, `test/IpfsAndIndexer.test.ts`, `evidence/ipfs/campaign-1-metadata.json` |
| A02 | Власний мінімальний індексатор подій та історія операцій в інтерфейсі (без дублікатів) | Виконано | `indexer/eventIndexer.ts`, `indexer/server.ts`, `test/IpfsAndIndexer.test.ts`, `e2e/frontend.e2e.ts` (T10), `evidence/indexer/{health,events}-response.json`, `evidence/screenshots/06-indexer-operation-history.png` |
