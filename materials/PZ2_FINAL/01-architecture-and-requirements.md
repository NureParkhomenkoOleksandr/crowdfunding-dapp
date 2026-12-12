# Розділ 1. Архітектура системи, рольова модель та матриця відповідності вимогам — CrowdFund dApp

Цей документ є першою частиною підсумкового комплекту матеріалів для оформлення звіту та захисту Практичного заняття № 2 з дисципліни **«Технологія блокчейн та машинне навчання»**. Усі технічні деталі, назви полів, ролей, інтерфейсів і статусів звірені безпосередньо з вихідним кодом (`contracts/`, `indexer/`, `ipfs/`, `frontend/`) та перевіреними артефактами в каталозі `evidence/`.

---

## 1.1. Титульна інформація та мета роботи

- **Назва проєкту:** **CrowdFund dApp** — децентралізована платформа краудфандингу з гарантованим поверненням коштів та ERC-20 винагородами.
- **Дисципліна:** Технологія блокчейн та машинне навчання.
- **Практичне заняття:** № 2 («Смарт-контракти та dApp»).
- **Обраний варіант методички:** **Варіант A — «Краудфандинг із поверненням коштів»**.
- **Обрані додаткові завдання (рівно 2):**
  1. **IPFS-метадані кампаній:** зберігання канонічних JSON-метаданих в IPFS (`CIDv1`, `bafkrei...`) із фіксацією у блокчейні виключно рядка `metadataCid`.
  2. **Власний мінімальний індексатор подій:** історична (`backfill`) та жива синхронізація подій усіх трьох виробничих контрактів із дедуплікацією `${transactionHash}:${logIndex}` та відображенням вкладки «Історія операцій» у вебінтерфейсі.
- **Технологічний стек:**
  - Смарт-контракти: **Solidity `0.8.24`** (`evmVersion: "shanghai"`, optimizer `runs: 200`), **OpenZeppelin Contracts `5.6.1`** (`ERC20`, `AccessControl`, `Pausable`, `ReentrancyGuard`), **Hardhat `2.30.0`**.
  - Тестування та безпека: **TypeScript `5.9.3`**, **ethers.js `6.17.0`**, **solidity-coverage `0.8.17`**, **Slither `0.11.6`** (102 детектори), **hardhat-gas-reporter**, **Playwright (`playwright-core 1.66.0`)**.
  - Інфраструктура та інтерфейс: **Node.js `v24.16.0`**, **IPFS Kubo `v0.43.1`** (`docker-compose.ipfs.yml`) + підтримка **Pinata**, **Vite + Vanilla JavaScript + ethers.js v6 + MetaMask**.
- **Тестові мережі:** локальна мережа Hardhat (`chainId: 31337`) та публічна тестова мережа **Ethereum Sepolia (`chainId: 11155111`, блок розгортання `12322074`)**.
- **Публічний репозиторій GitHub:** https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp

### Обґрунтування вибору варіанта A
Варіант **A («Краудфандинг із поверненням коштів»)** обрано тому, що він природно об'єднує всі ключові інженерні й безпекові патерни смарт-контрактів Ethereum в одній зрозумілій предметній моделі:
- чіткий скінченний автомат життєвого циклу (`Active → Successful → PaidOut` або `Active → Failed`);
- роботу з часовими обмеженнями (`block.timestamp` і дедлайни) та фінансовим порогом (`totalRaised >= goal`);
- необхідність захищеної моделі **Pull Payments** із **Checks-Effects-Interactions (CEI)** та `ReentrancyGuard` як для виплат авторам, так і для індивідуального повернення коштів вкладникам;
- природну інтеграцію з **ERC-20** токеном винагород (`CFR`), off-chain метаданими в **IPFS** (`CIDv1`) та власним **індексатором подій**.

### Мета роботи
Спроєктувати, реалізувати, перевірити на безпеку, оптимізувати за газом і розгорнути в локальній та публічній тестовій мережі **Ethereum Sepolia** повноцінний децентралізований застосунок (**CrowdFund dApp**), що складається з трьох взаємопов'язаних виробничих смарт-контрактів на Solidity (включно з ERC-20 токеном винагород `CFR`), ізольованої демонстрації та відбиття атаки повторного входу (Reentrancy), підсистеми зберігання метаданих в IPFS, власного індексатора подій та вебінтерфейсу з інтеграцією MetaMask.

---

## 1.2. Опис предметної області та 8 користувацьких сценаріїв

### Предметна область
У традиційних централізованих платформах краудфандингу вкладники змушені покладатися на оператора платформи щодо збереження зібраних коштів, дотримання строків збору та повернення внесків у разі недосягнення фінансової цілі. **CrowdFund dApp** переносить усі фінансові правила на рівень детермінованих смарт-контрактів Ethereum:
- запускати кампанії мають право лише перевірені активні автори з реєстру `CreatorRegistry` (`isActiveCreator(msg.sender)`);
- усі внески ETH зберігаються безпосередньо на балансі контракту `Crowdfunding` до завершення дедлайну (`block.timestamp < deadline`);
- після настання дедлайну (`block.timestamp >= deadline`) будь-який учасник мережі може зафіксувати підсумок кампанії (`finalizeCampaign`):
  - якщо `totalRaised >= goal`, кампанія переходить у стан **`Successful`** — автор самостійно забирає зібрані ETH за схемою **Pull Payment** (`withdrawFunds`, перехід у `PaidOut`), а кожен вкладник може закарбувати пропорційну кількість ERC-20 токенів винагороди **CrowdFund Reward (`CFR`)** (`claimReward`, сума `contributed * rewardRate`);
  - якщо `totalRaised < goal`, кампанія переходить у стан **`Failed`** — кожен вкладник самостійно забирає точну суму свого внеску через `claimRefund` (схема **Pull Payment**);
- у разі виявлення інциденту безпеки уповноважений оператор може миттєво активувати аварійну зупинку (`pause()`).

### Користувацькі сценарії (8 сценаріїв)
1. **Реєстрація автора кампанії (Admin):** Адміністратор (`DEFAULT_ADMIN_ROLE`) реєструє нового автора через `CreatorRegistry.registerCreator(creator, name, metadataCid)`. У `_creators[creator]` створюється профіль зі статусом `active = true`, адреса додається до `_creatorList`, а акаунту надається роль `CREATOR_ROLE`.
2. **Створення кампанії з метаданими в IPFS (Creator):** Активний автор завантажує канонічний JSON-опис кампанії (назва, опис, категорія, часова мітка) через IPFS-сервіс, отримує специфікаційний `CIDv1` (`bafkrei...`) і викликає `Crowdfunding.createCampaign(goal, deadline, metadataCid)`. У `_campaigns[campaignId]` зберігається виключно рядок `metadataCid`, а кампанія набуває стану `Active`.
3. **Фінансування кампанії вкладниками (Backer):** Один або кілька вкладників надсилають ETH через `Crowdfunding.contribute(campaignId)` до настання дедлайну (`block.timestamp < deadline`). Внески накопичуються в `_contributions[campaignId][backer]`, збільшується `totalRaised`, а для кожного нового вкладника — лічильник `contributorCount`.
4. **Фіналізація успішної кампанії після дедлайну (Будь-який учасник):** Після досягнення `block.timestamp >= deadline` будь-який користувач викликає `finalizeCampaign(campaignId)`. За умови `totalRaised >= goal` стан кампанії незворотно переходить у `Successful`.
5. **Самостійне виведення зібраних коштів автором (Creator — Pull Payment):** Автор успішної кампанії викликає `withdrawFunds(campaignId)`. Контракт із дотриманням CEI та `nonReentrant` спершу переводить `campaign.state` у `PaidOut`, емітує `FundsWithdrawn`, і лише після цього переказує `totalRaised` ETH через `.call{value: amount}("")`.
6. **Отримання ERC-20 винагороди вкладником (Backer):** Вкладник успішної кампанії (у стані `Successful` або `PaidOut`) викликає `claimReward(campaignId)`. Контракт фіксує `_rewardClaimed[campaignId][msg.sender] = true`, емітує `RewardClaimed` і викликає `IRewardToken.mint(msg.sender, contributed * rewardRate)`.
7. **Провал кампанії та повернення коштів (Backer — Pull Payment):** Якщо після дедлайну `totalRaised < goal`, `finalizeCampaign(campaignId)` переводить кампанію в стан `Failed`. Кожен вкладник незалежно викликає `claimRefund(campaignId)`: контракт спершу обнуляє `_contributions[campaignId][msg.sender] = 0`, емітує `RefundClaimed`, і лише потім повертає ETH через `.call{value: contributed}("")`.
8. **Аварійна зупинка та блокування неавторизованих дій (Admin / Pauser / Security):** Власник `PAUSER_ROLE` (у `Crowdfunding` і `CreatorRegistry`) або `DEFAULT_ADMIN_ROLE` (у `RewardToken`) викликає `pause()`, блокуючи всі операції запису до виклику `unpause()`. Деактивація автора (`setCreatorStatus(creator, false)`) відкликає `CREATOR_ROLE` і забороняє створювати нові кампанії, не блокуючи завершення, виплати або повернення за вже створеними кампаніями.

---

## 1.3. Архітектура системи та діаграма компонентів

Система реалізована за принципом суворого розділення відповідальності:
- **Рівень смарт-контрактів (`contracts/`):** три виробничі контракти взаємодіють між собою виключно через інтерфейси (`contracts/interfaces/ICreatorRegistry.sol`, `IRewardToken.sol`, `ICrowdfunding.sol`):
  - `CreatorRegistry.sol` зберігає профілі авторів у `_creators` (`mapping(address => CreatorProfile)`) та індексний масив `_creatorList` для пагінованого читання `getCreators(offset, limit)`; аварійна зупинка контролюється роллю `PAUSER_ROLE`.
  - `RewardToken.sol` реалізує стандарт ERC-20 (`CrowdFund Reward`, символ `CFR`, `18` знаків); право емісії (`MINTER_ROLE`) має виключно `Crowdfunding`, а аварійна зупинка (`pause()`/`unpause()`, що блокує `_update`) контролюється роллю `DEFAULT_ADMIN_ROLE`.
  - `Crowdfunding.sol` зберігає кампанії у `_campaigns` (`mapping(uint256 => Campaign)`), внески в `_contributions` (`mapping(uint256 => mapping(address => uint96))`), ознаку отримання винагород у `_rewardClaimed` (`mapping(uint256 => mapping(address => bool))`) та лічильник `_campaignCount`; аварійна зупинка контролюється роллю `PAUSER_ROLE`.
- **Рівень індексації та IPFS (`indexer/`, `ipfs/`):** легковагий Node.js HTTP-сервіс (`:4000`) об'єднує `EventIndexer` і `IpfsService`. `EventIndexer` виконує історичний backfill і періодичне опитування нових блоків через **`provider.getLogs`** чанками по **`2000` блоків** (`chunkSize = 2000`) за сигнатурами 12 подій трьох контрактів, дедуплікує їх за `${txHash}:${logIndex}` та зберігає JSON-чекпоінт. `IpfsService` обчислює специфікаційний `CIDv1` (`bafkrei...`) і підтримує реальні режими **`kubo`** (IPFS Kubo `v0.43.1`), **`pinata`** (Pinata REST API) та офлайн-режим `local` для локальних тестів.
- **Рівень вебінтерфейсу (`frontend/`):** односторінковий застосунок на Vite + Vanilla JS + ethers.js v6, що напряму виконує RPC-читання і транзакції через MetaMask, декодує всі власні помилки українською мовою без сирого hex (`frontend/src/errors.js`) та взаємодіє з індексатором і IPFS-шлюзом через HTTP REST.

```mermaid
flowchart LR
    UI["Web UI (Vite + Vanilla JS + MetaMask)"]
    IDX["EventIndexer & IPFS Gateway (Node.js :4000)"]
    IPFS["IPFS Storage (CIDv1: Kubo v0.43.1 / Pinata / Local)"]
    CF["Crowdfunding.sol (_campaigns, _contributions, _rewardClaimed)"]
    CR["CreatorRegistry.sol (_creators, _creatorList)"]
    RT["RewardToken.sol (ERC-20 CFR)"]

    UI -->|"MetaMask TX / RPC Reads"| CF
    UI -->|"MetaMask TX / RPC Reads"| CR
    UI -->|"Read CFR Balance"| RT
    UI -->|"POST /api/ipfs & GET /ipfs/:cid"| IDX
    UI -->|"GET /api/events & GET /health"| IDX
    IDX -->|"Pin / Fetch CIDv1 (bafkrei...)"| IPFS
    IDX -->|"provider.getLogs (2000-block chunks) + Live Polling"| CF
    IDX -->|"provider.getLogs (2000-block chunks) + Live Polling"| CR
    IDX -->|"provider.getLogs (2000-block chunks) + Live Polling"| RT
    CF -->|"ICreatorRegistry.isActiveCreator()"| CR
    CF -->|"IRewardToken.mint()"| RT
```

---

## 1.4. Діаграма станів головного контракту `Crowdfunding` та інваріанти

```mermaid
stateDiagram-v2
    [*] --> Active : createCampaign() [active creator, goal > 0, deadline > block.timestamp]
    Active --> Active : contribute() [block.timestamp < deadline, msg.value > 0]
    Active --> Successful : finalizeCampaign() [block.timestamp >= deadline && totalRaised >= goal]
    Active --> Failed : finalizeCampaign() [block.timestamp >= deadline && totalRaised < goal]
    Successful --> PaidOut : withdrawFunds() [msg.sender == creator, CEI + nonReentrant]
    Successful --> Successful : claimReward() [backer, !_rewardClaimed]
    PaidOut --> PaidOut : claimReward() [backer, !_rewardClaimed]
    Failed --> Failed : claimRefund() [backer, _contributions > 0, CEI + nonReentrant]
```

### Ключові інваріанти системи
1. **Монотонність і незворотність станів:** дозволені виключно переходи `Active -> Successful -> PaidOut` або `Active -> Failed`. Повернення до попереднього стану чи повторна фіналізація неможливі (`InvalidCampaignState`).
2. **Одноразовість кожної фінансової виплати:**
   - `withdrawFunds` виконується рівно один раз завдяки незворотному переходу `Successful -> PaidOut` до зовнішнього переказу;
   - `claimRefund` обнуляє `_contributions[campaignId][msg.sender] = 0` до переказу ETH;
   - `claimReward` встановлює `_rewardClaimed[campaignId][msg.sender] = true` до виклику `rewardToken.mint(...)`.
3. **Закон збереження балансу ETH:** у будь-який момент `address(crowdfunding).balance` дорівнює сумі `totalRaised` усіх кампаній у станах `Active` та `Successful` плюс сума неповернутих записів `_contributions` у кампаніях зі станом `Failed`. У `Crowdfunding.sol` навмисно відсутні `receive()` і `fallback()`, що запобігає випадковим прямим переказам ETH поза логікою `contribute()`.

---

## 1.5. Таблиця ролей і прав доступу (5 ролей)

Рольова модель побудована на базі `OpenZeppelin AccessControl` у поєднанні з доменною роллю вкладника (3 бізнес-ролі + 2 спеціалізовані технічні ролі):

| № | Роль | Технічний ідентифікатор | Де застосовується та як призначається | Дозволені операції | Механізм перевірки |
|---|---|---|---|---|---|
| 1 | **Адміністратор (Admin)** | `DEFAULT_ADMIN_ROLE` (`0x00...00`) | Надається адресі `admin` у конструкторах `CreatorRegistry`, `RewardToken`, `Crowdfunding` | Реєстрація та активація/деактивація авторів (`registerCreator`, `setCreatorStatus`), керування ролями (`grantRole`/`revokeRole`), `pause()` / `unpause()` у `RewardToken` | `onlyRole(DEFAULT_ADMIN_ROLE)` |
| 2 | **Автор кампанії (Creator)** | `CREATOR_ROLE` + `_creators[addr].active == true` | Призначається адміністратором через `CreatorRegistry.registerCreator(...)` або `setCreatorStatus(addr, true)` | Створення кампаній (`createCampaign`), оновлення власного CID профілю (`updateCreatorMetadata`), виведення зібраних коштів (`withdrawFunds`) власної успішної кампанії | `creatorRegistry.isActiveCreator(msg.sender)` (міжконтрактно); `msg.sender == campaign.creator` при виплаті |
| 3 | **Вкладник (Backer)** | Динамічна доменна роль (`_contributions[id][addr] > 0`) | Набувається автоматично після виклику `Crowdfunding.contribute(id)` із `msg.value > 0` | Внесення ETH, фіналізація кампанії після дедлайну, повернення внеску (`claimRefund`) у проваленій кампанії, отримання ERC-20 винагороди (`claimReward`) в успішній/виплаченій кампанії | Перевірки `_contributions[id][msg.sender] > 0` та `!_rewardClaimed[id][msg.sender]` |
| 4 | **Оператор паузи (Pauser)** | `PAUSER_ROLE` (`keccak256("PAUSER_ROLE")`) | Надається `admin` у конструкторах **`Crowdfunding`** та **`CreatorRegistry`**; може бути делегована окремому акаунту безпеки | Аварійна зупинка (`pause()`) та відновлення (`unpause()`) критичних операцій `Crowdfunding` і `CreatorRegistry` | `onlyRole(PAUSER_ROLE)` |
| 5 | **Емітент винагород (Minter)** | `MINTER_ROLE` (`keccak256("MINTER_ROLE")`) | Надається скриптом розгортання `scripts/deploy.ts` у `RewardToken` виключно адресі контракту `Crowdfunding` | Карбування (`RewardToken.mint`) ERC-20 токенів `CFR` для вкладників успішних кампаній | `onlyRole(MINTER_ROLE)` |

---

## 1.6. Матриця відповідності вимогам методички (22 обов'язкові + 2 додаткові)

Джерело вимог: `materials/ПЗ 2 - Смарт-контракти та dApp (4).docx` (варіант **A**).

### Обов'язкові вимоги (`M01`–`M22`)

| ID | Категорія | Вимога методички | Статус | Перевірені докази / Артефакти |
|---|---|---|---|---|
| **M01** | Проєктування і контракти | Опис ролей, користувацькі сценарії (6–10), діаграма станів головного контракту | **Виконано** | `materials/PZ2_FINAL/01-architecture-and-requirements.md`, `docs/architecture.md` (5 ролей, 8 сценаріїв, діаграма станів Mermaid) |
| **M02** | Проєктування і контракти | Три контракти, які взаємодіють через інтерфейси; один реалізує ERC-20 | **Виконано** | `contracts/CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol`, `contracts/interfaces/*.sol` |
| **M03** | Проєктування і контракти | Рольова модель щонайменше з трьома ролями | **Виконано** | 5 ролей: `DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`, `MINTER_ROLE` + динамічна роль Вкладника |
| **M04** | Проєктування і контракти | Структуровані дані (`struct` + `mapping`) і функції читання з пагінацією | **Виконано** | `Crowdfunding.getCampaigns(offset, limit)`, `CreatorRegistry.getCreators(offset, limit)` (`MAX_PAGE_SIZE = 50`) |
| **M05** | Проєктування і контракти | Приймання і розподіл коштів за схемою pull payments | **Виконано** | `Crowdfunding.withdrawFunds()`, `Crowdfunding.claimRefund()`, `Crowdfunding.claimReward()` |
| **M06** | Проєктування і контракти | Логіка, що спрацьовує за умовою: дедлайн і поріг суми | **Виконано** | `contribute()` (`block.timestamp < deadline`), `finalizeCampaign()` (`block.timestamp >= deadline`, `totalRaised >= goal`) |
| **M07** | Проєктування і контракти | Події для всіх змін стану, власні помилки, коментарі NatSpec | **Виконано** | Усі 3 виробничі контракти + інтерфейси (0 текстових `require`, повний NatSpec) |
| **M08** | Проєктування і контракти | Аварійна зупинка критичних функцій (`Pausable`) | **Виконано** | `pause()` / `unpause()` + `whenNotPaused` у `Crowdfunding` (`PAUSER_ROLE`), `CreatorRegistry` (`PAUSER_ROLE`) та `RewardToken` (`DEFAULT_ADMIN_ROLE`) |
| **M09** | Безпека і тести | Вразлива версія функції, контракт-атакувальник, тест успішної атаки та тест відбитої атаки | **Виконано** | `contracts/test/VulnerableCrowdfunding.sol`, `ReentrancyAttacker.sol`, `test/ReentrancyAttack.test.ts`, `evidence/tests/test-results.txt` |
| **M10** | Безпека і тести | Не менше 25 автоматичних тестів | **Виконано** | **52/52** Hardhat unit/integration тестів + **10/10** Playwright real-browser E2E (`evidence/tests/test-results.txt`, `evidence/e2e/playwright-e2e-results.json`) |
| **M11** | Безпека і тести | Покриття рядків і гілок не нижче 90 %; звіт про покриття наведено у звіті | **Виконано** | **100.00% Stmts, 98.81% Branches, 100.00% Funcs, 100.00% Lines** (`evidence/coverage/coverage-report.txt`, `screenshots/coverage-contracts-html.png`) |
| **M12** | Безпека і тести | Тести з керуванням часом локальної мережі та тести на всі випадки відмови | **Виконано** | `time.increaseTo` / `setNextBlockTimestamp` (`deadline - 1`, `deadline`) та перевірка всіх custom errors у `test/*.test.ts` |
| **M13** | Безпека і тести | Звіт Slither із поясненням до кожного зауваження | **Виконано** | **Slither 0.11.6** (102 детектори): 0 High / 0 Medium / 0 Reentrancy + розбір усіх 7 зауважень (`evidence/slither/slither-production.{txt,json}`, `slither-vulnerable.{txt,json}`) |
| **M14** | Газ і розгортання | Звіт про газ по функціях | **Виконано** | `evidence/gas/hardhat-gas-report.txt` (`solc 0.8.24`, `optimizer runs=200`) |
| **M15** | Газ і розгортання | Щонайменше дві реальні оптимізації газу з таблицею «до і після» | **Виконано** | `scripts/gas-benchmark.ts`, `evidence/gas/gas-optimization-comparison.{md,json}` (до −41.69% на `contribute`, −37.74% на `finalizeCampaign`, −31.75% на `getCampaigns`) |
| **M16** | Газ і розгортання | Параметризований скрипт розгортання; контракти розгорнуті локально і в Sepolia | **Виконано** | `scripts/deploy.ts`, `evidence/deploy/localhost-deployment.json`, `evidence/deploy/sepolia-deployment.json`, `evidence/deploy/sepolia-onchain-check.json` (блок `12322074`, `allOnChainAssertionsPassed: true`) |
| **M17** | Газ і розгортання | Адреси контрактів і посилання на верифікований код наведені у звіті | **Виконано** | Усі 3 контракти верифіковано в Sepolia Etherscan V2 (`evidence/deploy/sepolia-verification.{json,md}`, прямі посилання `#code` у Розділі 4, `screenshots/manual-sepolia/sepolia-11-technical-info.png`) |
| **M18** | Застосунок | Підключення MetaMask і перевірка мережі | **Виконано** | `frontend/src/main.js`, `frontend/src/config.js`, реальний MetaMask у Sepolia (`screenshots/manual-sepolia/sepolia-01-metamask-connect-network.png`), виявлення неправильної мережі (`screenshots/01-wrong-network-banner.png`), Playwright `T01–T02` |
| **M19** | Застосунок | Читання стану, надсилання транзакцій із відображенням статусу, реакція на події | **Виконано** | `frontend/src/main.js`, підтверджено в Sepolia (`sepolia-03-campaign-confirmed.png`, `sepolia-04-contribute.png`, `sepolia-06-finalized.png`, `sepolia-06-success-payout.png`, `sepolia-07-reward.png`, `sepolia-09-refund.png`) та у Playwright E2E `T03–T09` |
| **M20** | Застосунок | Зрозумілі повідомлення про помилки (декодування Custom Errors) | **Виконано** | `frontend/src/errors.js`, перевірено в Sepolia (`screenshots/manual-sepolia/sepolia-05-error.png` — *«Кампанія ще триває: фіналізація можлива лише після настання дедлайну.»*, `0` сирого hex) та у Playwright `T06` |
| **M21** | Застосунок | Повний сценарій продемонстровано від імені двох різних акаунтів | **Виконано** | **Ручна демонстрація в Sepolia через MetaMask** від двох акаунтів (`CrowdFund Admin` + `CrowdFund Backer`, 2 кампанії, 10 tx / 11 подій, `07-manual-sepolia-demo.md`, `screenshots/manual-sepolia/sepolia-01..12*.png`) + локальний CLI E2E + Playwright `10/10` |
| **M22** | Застосунок | `README.md`, `.env.example`; ключів у репозиторії немає | **Виконано** | `README.md`, `.env.example`, `.gitignore`, публічний GitHub `https://github.com/NureParkhomenkoOleksandr/crowdfunding-dapp`, `0` секретів у файлах та історії Git |

### Додаткові завдання (`A01`–`A02`, обрано рівно 2)

| ID | Вимога методички | Статус | Перевірені докази / Артефакти |
|---|---|---|---|
| **A01** | Файли або метадані в IPFS, у контракті зберігається лише їхній ідентифікатор (CID) | **Виконано** | `ipfs/ipfsService.ts` (`CIDv1` `bafkrei...`), живий **IPFS Kubo `v0.43.1`** (`isRealIpfs = true`, `pinType = recursive`, `evidence/ipfs/kubo-live-integration.json`), 3 живі `CIDv1` у Sepolia (автор + Кампанії #1 і #2), `screenshots/manual-sepolia/sepolia-11-technical-info.png`, `sepolia-12-ipfs-metadata.png` |
| **A02** | Власний мінімальний індексатор подій та історія операцій в інтерфейсі (без дублікатів) | **Виконано** | `indexer/eventIndexer.ts` (`provider.getLogs` чанками по 2000 блоків + live polling, дедуплікація `${txHash}:${logIndex}` — `0` дублікатів), `11` живих подій Sepolia (`evidence/indexer/sepolia-{health,events}-response.json`), `screenshots/manual-sepolia/sepolia-10-indexer-history.png` |
