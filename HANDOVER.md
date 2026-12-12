# HANDOVER.md — Передача проєкту CrowdFund dApp (Практичне заняття № 2)

Цей документ фіксує фінальний стан замороженого проєкту **`crowdfunding-dapp`** (варіант **A — Краудфандинг із поверненням коштів**, 2 додаткові завдання: **IPFS** + **Індексатор подій**), публічне посилання GitHub, структуру комплекту звіту `materials/PZ2_FINAL/`, вміст архіву `PZ2_FINAL_HANDOVER.zip` та `SHA256SUMS.txt`.

- **Публічний репозиторій GitHub:** https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp
- **Тестова мережа:** Ethereum Sepolia (`chainId: 11155111`, блок розгортання `12322074`)
- **Статус коду:** **ЗАМОРОЖЕНО** (смарт-контракти, ABI, бізнес-логіка та фінальний UI повністю перевірені й не змінюються)

---

## 1. Підсумковий статус усіх етапів (`PZ2-01` – `PZ2-06`)

| Етап | Зміст | Статус | Ключові результати |
|---|---|---|---|
| **PZ2-01** | Проєктування та ініціалізація | **Завершено** (`58bb23b`) | 5 ролей, 8 сценаріїв, 3 інтерфейси (`contracts/interfaces/`), Hardhat + OpenZeppelin v5 + Slither. |
| **PZ2-02** | Реалізація контрактів, IPFS, індексатора, UI | **Завершено** (`11d9e9c`) | `CreatorRegistry`, `RewardToken`, `Crowdfunding`, ізольовані тестові контракти, `ipfs/`, `indexer/`, `frontend/`. |
| **PZ2-03** | Тести, покриття, Slither, газ, E2E | **Завершено** (`f2bf40f`, `b21c662`, `47adbb2`) | **52/52** Hardhat тестів; **10/10** Playwright E2E; **100.00% Lines / 98.81% Branches**; **Slither 0.11.6** (`0 High / 0 Medium`); 2 оптимізації газу (до **−41.69%**). |
| **PZ2-04** | Живий IPFS Kubo `v0.43.1`, Sepolia деплой і верифікація | **Завершено** (`7a7ec4b`, `1def796`, `0f27679`) | Kubo `v0.43.1` (`isRealIpfs = true`, `pinType = recursive`); 3 контракти у Sepolia (блок `12322074`, `0.000029787537782617 ETH`); **3/3 верифіковано в Sepolia Etherscan V2**. |
| **PZ2-05** | Підготовка комплекту звіту та полірування UI | **Завершено** (`9f33882`, `91fba56`, `80a025d`) | Український комплект `materials/PZ2_FINAL/`; фінальна косметична очистка UI, винесення технічних деталей у згортаний блок; Playwright `10/10` PASS. |
| **PZ2-06** | Ручна демонстрація в Sepolia, GitHub-реліз та фінальний архів | **Завершено** | Повна ручна демонстрація з реальним **MetaMask** і 2 акаунтами у Sepolia (2 кампанії, 10 tx / 11 подій, 18 відібраних скріншотів); **22/22 + 2/2 вимоги виконано**; публікація на GitHub; архів `PZ2_FINAL_HANDOVER.zip` + `SHA256SUMS.txt`. |

---

## 2. Структура комплекту звіту та захисту (`materials/PZ2_FINAL/`)

> **Примітка:** фінальний `.docx` / `.pdf` навмисно не генерувався до надання зразка оформлення попередніх робіт. Оригінальна методичка `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` залишена незмінною та виключена з публічного GitHub (`.gitignore`), але включена до локального архіву `PZ2_FINAL_HANDOVER.zip` для зручності верстки звіту.

| Файл | Призначення |
|---|---|
| `materials/PZ2_FINAL/01-architecture-and-requirements.md` | Титульна інформація, мета, обґрунтування варіанта A, 8 сценаріїв, архітектура, діаграми Mermaid, таблиця 5 ролей, повна матриця відповідності `M01–M22` + `A01–A02`, публічне посилання GitHub. |
| `materials/PZ2_FINAL/02-contracts-and-code.md` | Опис `CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol` та інтерфейсів, таблиці функцій, подій і помилок, ключові фрагменти коду з поясненнями. |
| `materials/PZ2_FINAL/03-security-tests-coverage-slither.md` | Атака Reentrancy (`VulnerableCrowdfunding` vs `Crowdfunding`), результати 52/52 Hardhat + 10/10 Playwright E2E, покриття `100% / 98.81%`, звіт Slither `0.11.6` із розбором 7 зауважень. |
| `materials/PZ2_FINAL/04-gas-and-sepolia-deployment.md` | Газовий звіт `hardhat-gas-reporter`, таблиця 2 оптимізацій «до і після», адреси й посилання 3 верифікованих контрактів Sepolia, пояснення різниці оцінки й факту (EIP-8037) та окреме порівняння Hardhat vs Sepolia. |
| `materials/PZ2_FINAL/05-additional-tasks-ipfs-indexer.md` | Реалізація та жива перевірка IPFS Kubo `v0.43.1` (3 реальні `CIDv1` у Sepolia) та власного індексатора подій (11 подій Sepolia, `0` дублікатів). |
| `materials/PZ2_FINAL/06-defense-and-qa.md` | Сценарій короткого захисту на **5–7 хвилин** на існуючих даних Sepolia (без нових транзакцій), висновки з конкретними числами, відповіді на всі 8 питань методички + 6 додаткових питань викладача. |
| `materials/PZ2_FINAL/07-manual-sepolia-demo.md` | Повні перевірені результати ручної демонстрації в Sepolia (2 акаунти MetaMask, 2 кампанії, усі 10 tx hashes із посиланнями на Etherscan, номери блоків, суми, кінцеві баланси). |
| `materials/PZ2_FINAL/screenshots/README.md` | Каталог **18 відібраних оригінальних скріншотів** із підписами українською мовою та прив'язкою до вимог методички. |
| `materials/PZ2_FINAL/screenshots/` | 18 оригінальних скріншотів ручної демонстрації Sepolia (`manual-sepolia/sepolia-01..12*.png`), HTML-покриття (`coverage-contracts-html.png`), перевірки мережі (`01-wrong-network-banner.png`) та архівні скріншоти перевірок. |

---

## 3. Структура архіву `PZ2_FINAL_HANDOVER.zip`

Архів `PZ2_FINAL_HANDOVER.zip` у корені проєкту містить виключно необхідні матеріали для оформлення звіту, захисту й перевірки цілісності (без `.env`, секретів, `node_modules/`, `.git/`, кешів, `.venv-slither/`, локальних IPFS-даних):

- `HANDOVER.md` — цей огляд структури комплекту;
- `SHA256SUMS.txt` — контрольні суми SHA-256 усіх файлів у складі архіву;
- `README.md`, `.env.example`, `PROJECT_CONTEXT.md`, `progress.md`;
- `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` — оригінальна методичка (лише в локальному архіві передачі, відсутня на GitHub);
- `materials/PZ2_FINAL/` — усі 7 розділів звіту/захисту (`01..07-*.md`) та відібрані оригінальні скріншоти;
- `docs/` — робоча технічна документація (`architecture.md`, `requirements-checklist.md`, `security-analysis.md`, `sepolia-deployment-guide.md`, `report-materials.md`, `defense-demo-guide.md`);
- `evidence/` — автентичні логи тестів, покриття, Slither, газу, деплою/верифікації Sepolia, IPFS Kubo, індексатора, Playwright E2E та ручної демонстрації Sepolia (`sepolia-manual-demo-results.{json,md}`);
- `contracts/`, `ipfs/`, `indexer/`, `scripts/`, `deployments/sepolia.json`, `frontend/index.html`, `frontend/src/`, `test/`, `e2e/` — заморожений вихідний код проєкту.

---

## 4. Аудит безпеки та публікації GitHub

- **Історія Git (`.env` / `materials/*.docx`):** жодного разу не комітились (`0` записів).
- **Пошук секретів у відстежуваних файлах:** `0` приватних ключів, JWT, API-ключів або seed-фраз.
- **Публічний репозиторій GitHub:** https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp (доступний публічно, `HEAD` синхронізований без force push).
