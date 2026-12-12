# Розділ 3. Безпека, демонстрація атаки Reentrancy, тестування, покриття коду та Slither — CrowdFund dApp

Усі наведені у цьому розділі результати тестів, покриття коду та статичного аналізу отримані реальним виконанням інструментів і підтверджені збереженими артефактами в каталозі `evidence/`.

---

## 3.1. Демонстрація атаки повторного входу (Reentrancy)

Навчальні контракти ізольовані в каталозі `contracts/test/` і повністю виключені зі скрипту розгортання `scripts/deploy.ts`:
- **`contracts/test/VulnerableCrowdfunding.sol`** — мінімальна навмисно вразлива версія `claimRefund` (рядки 101–114), у якій порушено порядок CEI (зовнішній `.call{value: amount}("")` у рядку 109 виконується **до** обнулення `contributions[campaignId][msg.sender] = 0` у рядку 112) і відсутній `ReentrancyGuard`.
- **`contracts/test/ReentrancyAttacker.sol`** — контракт-атакувальник із функціями `depositToCampaign` (рядки 45–49), `attack` (рядки 53–57) та зворотним викликом `receive()` (рядки 60–67), який рекурсивно викликає `victimContract.claimRefund(attackCampaignId)`, доки баланс цільового контракту `>= attackAmount`.

### Вразливий код (`contracts/test/VulnerableCrowdfunding.sol`, рядки 101–114)
```solidity
function claimRefund(uint256 campaignId) external {
    if (campaignId == 0 || campaignId > campaignCount) revert CampaignNotFound();
    if (campaigns[campaignId].state != CampaignState.Failed) revert CampaignNotFailed();

    uint256 amount = contributions[campaignId][msg.sender];
    if (amount == 0) revert NothingToRefund();

    // VULNERABILITY: External call executed BEFORE zeroing contributions[campaignId][msg.sender].
    (bool success, ) = payable(msg.sender).call{value: amount}("");
    if (!success) revert EthTransferFailed();

    contributions[campaignId][msg.sender] = 0;
    emit RefundClaimed(campaignId, msg.sender, amount);
}
```

### Хід експерименту та результати (`test/ReentrancyAttack.test.ts`, лог `evidence/tests/test-results.txt`)
1. Створюється кампанія #1 з ціллю `10.0 ETH`. Чесний вкладник (жертва) вносить **`3.0 ETH`**, контракт `ReentrancyAttacker` вносить **`1.0 ETH`** (сумарний баланс контракту — **`4.0 ETH`**).
2. Після дедлайну кампанія фіналізується у стан `Failed` (`4.0 < 10.0 ETH`).
3. Викликається `attacker.attack(1)`:
   - На **`VulnerableCrowdfunding`** атака **вдається**: `receive()` тричі повторно входить у `claimRefund(1)` (`reentrancyCount = 3`), виводячи всі **`4.0 ETH`** (зокрема **`3.0 ETH`** чесного вкладника). Баланс контракту падає до **`0.0 ETH`**, а спроба жертви забрати свій внесок завершується відмовою `EthTransferFailed`.
   - На виробничому **`Crowdfunding.sol`** та сама атака **повністю відбивається**: по-перше, `_contributions[1][attacker] = 0` виконується до `.call` (CEI), по-друге, повторний вхід миттєво блокується `nonReentrant` (`ReentrancyGuardReentrantCall`), через що `.call` повертає `false` і вся транзакція атакувальника відкочується з `EthTransferFailed`. Баланс контракту залишається **`4.0 ETH`**, а жертва безперешкодно повертає свої **`3.0 ETH`**.

| Сценарій | Початковий баланс контракту | Внесок жертви | Внесок атакувальника | Результат `attacker.attack(1)` | Баланс контракту після | Баланс атакувальника після | Кошти жертви |
|---|---:|---:|---:|---|---:|---:|---|
| **Вразливий `VulnerableCrowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Успішна атака** (`reentrancyCount = 3`) | **0.0 ETH** | **4.0 ETH** | **3.0 ETH викрадено** (повернення падає з `EthTransferFailed`) |
| **Виробничий `Crowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Відбито** (revert `EthTransferFailed` через `ReentrancyGuardReentrantCall`) | **4.0 ETH** | **0.0 ETH** | **3.0 ETH у безпеці** (успішно повернуто жертві) |

---

## 3.2. Результати автоматичного тестування

### 1. Модульні та інтеграційні тести Hardhat (`npm test` → `evidence/tests/test-results.txt`)
За вимоги методички **>= 25 тестів** реалізовано та успішно пройдено **52/52 автоматичні тести**:
- `test/CreatorRegistry.test.ts` — **13 тестів**: ініціалізація ролей, реєстрація авторів, деактивація/реактивація, оновлення IPFS CID профілю, пагінація `getCreators` (`1..50`, вихід за межі), аварійна пауза, усі власні помилки.
- `test/RewardToken.test.ts` — **8 тестів**: параметри ERC-20 (`CrowdFund Reward`, `CFR`, 18 decimals), обмеження `MINTER_ROLE`, відмови `ZeroAddress` / `ZeroAmount`, блокування `mint` і `transfer` під час `pause()`.
- `test/Crowdfunding.test.ts` — **24 тести**: повний життєвий цикл успішної та проваленої кампаній, граничні часові тести через керування часом Hardhat (`time.increaseTo`, `setNextBlockTimestamp` для `deadline - 1`, `deadline`, `deadline + 60`), pull-виплати, pull-повернення, `claimReward`, тест відмови `EthTransferFailed` для контракту-отримувача, що відхиляє ETH, пагінація `getCampaigns`, пауза всіх 6 функцій запису та перевірка інваріанту збереження балансу ETH.
- `test/ReentrancyAttack.test.ts` — **2 тести**: доведення успішного викрадення 3.0 ETH у `VulnerableCrowdfunding` і відбиття атаки у виробничому `Crowdfunding`.
- `test/IpfsAndIndexer.test.ts` — **5 тестів**: еталонний вектор IPFS CIDv1 (`bafkrei...`), перевірка цілісності (`IpfsIntegrityError`), розрізнення режимів `kubo`/`pinata` та шлюзових fallback-переходів, backfill + live-синхронізація індексатора, дедуплікація, фільтрація та відновлення JSON-чекпоінта.

### 2. Автоматизований браузерний E2E-набір Playwright (`npm run test:e2e:browser` → `evidence/e2e/playwright-e2e-results.json`)
Виконано в реальному браузері **Google Chrome** (`1440×1100`, `playwright-core 1.66.0`, тривалість `26,060 мс`) проти живої локальної ноди Hardhat (`127.0.0.1:8545`), реальних розгорнутих контрактів, **реального контейнера IPFS Kubo `v0.43.1` (`IPFS_MODE=kubo`)**, живого індексатора (`127.0.0.1:4000`) і Vite-фронтенду (`127.0.0.1:5173`) із EIP-1193 мостом для 4 реальних акаунтів Hardhat (`#0`–`#3`):
- **Підсумок:** **10/10 сценаріїв (`T01`–`T10`) PASSED**, **`pageErrors = 0`**, **`consoleErrors = 0`**.
- **Охоплені сценарії:**
  - `T01`: read-only завантаження + підключення Admin `#0` (`0xf39F...2266`);
  - `T02`: виявлення неправильної мережі (`0xaa36a7`) і перемикання на цільову (`screenshots/01-wrong-network-banner.png`);
  - `T03`: реєстрація автора `#1` (`0x7099...79C8`) і перемикання акаунта (`screenshots/02-admin-panel.png`);
  - `T04`: створення кампанії #1 із реальним IPFS CIDv1 через Kubo (`bafkreib7cgxv2nho47oexytoci4y5pjueeuapn24rdg57aghp2vmckiffm`, `screenshots/03-campaign-created-ipfs.png`);
  - `T05`: внесок `1.5 ETH` від Backer `#1` (`0x3C44...93BC`) і миттєве live-оновлення прогресу (`150.0%`);
  - `T06`: декодування відмов контракту українською мовою без жодного сирого hex (`CampaignStillActive`, `NotActiveCreator`, `screenshots/04-error-decoding-uk.png`);
  - `T07`: фіналізація успішної кампанії #1 → pull-виведення `+1.4999 ETH` автором (`PaidOut`) → отримання `150 CFR` вкладником;
  - `T08`: провалена кампанія #2 (`5 ETH` ціль, `0.5 ETH` внесок Backer `#2`) → pull-повернення `+0.5000 ETH` (`screenshots/05-campaigns-paidout-and-failed.png`);
  - `T09`: аварійна пауза (`pause()`) та відновлення (`unpause()`) з індикацією `#pausedBanner`;
  - `T10`: живий індексатор (`Індексатор активний (блок #18 • IPFS: kubo (мережа))`), `13` проіндексованих подій, фільтрація за кампанією #1 (`5` рядків при `totalIndexed = 13`, `screenshots/06-indexer-operation-history.png`).

### 3. Локальний CLI E2E-сценарій від 4 акаунтів (`npm run demo:local` → `evidence/e2e/local-e2e-summary.json`)
- Автоматично перевірено обидві гілки життєвого циклу від 4 акаунтів Hardhat (`admin`, `creator`, `backer1`, `backer2`):
  - **Сценарій A (Успішна кампанія #1):** CID `bafkreihlldupnpim43whpqxbqk3sfzehmlimucfmeaeh2mphja2ep2all4`, ціль `2.0 ETH`, зібрано `2.2 ETH`, стан `PaidOut`, автор вивів `2.2 ETH`, `backer1` отримав `120.0 CFR`.
  - **Сценарій B (Провалена кампанія #2):** CID `bafkreidoip6qqpm2pinwqgqe56ivxbot65mvwxarjlohekca4ceh7bj4f4`, ціль `5.0 ETH`, зібрано `0.75 ETH`, стан `Failed`, `backer1` повернув `0.75 ETH`, повторне повернення відхилено (`doubleRefundRejected: true`).
  - **Перевірка дедуплікації індексатора:** `firstSync` (блоки `1..19`) → `newlyIndexed: 13`, `totalIndexed: 13`; повторний `resyncFromDeployBlock` (блоки `1..19`) → **`newlyIndexed: 0`**, `totalIndexed: 13` (`deduplicationPassed: true`).

---

## 3.3. Покриття коду (`solidity-coverage v0.8.17`)

Джерело: `evidence/coverage/coverage-report.txt` та HTML-звіт (скріншоти `screenshots/coverage-contracts-html.png`, `screenshots/coverage-html-report.png`). Вимога методички: **>= 90%** рядків і гілок.

| Контракт | % Stmts | % Branch | % Funcs | % Lines | Непокриті рядки |
|---|---:|---:|---:|---:|---|
| `CreatorRegistry.sol` | **100.00%** | **100.00%** | **100.00%** | **100.00%** | — |
| `Crowdfunding.sol` | **100.00%** | **98.11%** | **100.00%** | **100.00%** | — |
| `RewardToken.sol` | **100.00%** | **100.00%** | **100.00%** | **100.00%** | — |
| **Усього (виробничі контракти)** | **100.00%** | **98.81%** | **100.00%** | **100.00%** | — |

Візуальне підтвердження таблиці покриття контрактів збережено у файлі `materials/PZ2_FINAL/screenshots/coverage-contracts-html.png` (а загальний звіт — у `materials/PZ2_FINAL/screenshots/coverage-html-report.png`).

---

## 3.4. Статичний аналіз Slither (`Slither 0.11.6`, 102 детектори)

Статичний аналіз проведено за допомогою **Slither 0.11.6** (`solc 0.8.24`, 102 детектори) окремо для трьох виробничих контрактів та контрольно для вразливого контракту. Повні логи збережено у `evidence/slither/slither-production.{txt,json}` та `evidence/slither/slither-vulnerable.{txt,json}`.

### Підсумок для виробничих контрактів (`CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol`)
- **High:** **`0`**
- **Medium:** **`0`**
- **Reentrancy:** **`0`**
- **Low:** `5` (усі — детектор `timestamp`)
- **Informational:** `2` (обидва — детектор `low-level-calls`)
- **Усього зауважень:** `7` — кожне індивідуально розібрано нижче.

### Індивідуальний розбір усіх 7 зауважень Slither

| # | Детектор | Рівень | Розташування | Причина спрацювання та прийняте рішення |
|---|---|---|---|---|
| 1 | `timestamp` | Low | `Crowdfunding.createCampaign` (`Crowdfunding.sol:138`, `deadline <= block.timestamp`) | **Прийнятий компроміс.** Дедлайни кампаній краудфандингу вимірюються годинами або днями, тоді як крок слота PoS Ethereum становить ~12 секунд. Точність до секунд не є критичною. |
| 2 | `timestamp` | Low | `Crowdfunding.contribute` (`Crowdfunding.sol:171`, `block.timestamp >= deadline`) | **Прийнятий компроміс.** Можливий 12-секундний дрейф на межі дедлайну не створює економічної вразливості для багатогодинних чи багатоденних зборів. |
| 3 | `timestamp` | Low | `Crowdfunding.finalizeCampaign` (`Crowdfunding.sol:199`, `block.timestamp < deadline`) | **Прийнятий компроміс.** Після дедлайну фіналізацію може викликати будь-хто; зсув на один слот не дає змоги викрасти кошти або підробити підсумок. |
| 4 | `timestamp` | Low | `CreatorRegistry.isActiveCreator` (`CreatorRegistry.sol:119`) | **Хибне спрацювання (False Positive).** Taint-аналіз Slither позначає всю структуру `CreatorProfile` через поле `registeredAt = uint64(block.timestamp)`, хоча функція читає лише булеве поле `.active` і `hasRole(CREATOR_ROLE, account)`. |
| 5 | `timestamp` | Low | `CreatorRegistry.getCreator` (`CreatorRegistry.sol:125`) | **Хибне спрацювання (False Positive).** Перевірка `profile.account == address(0)` жодним чином не залежить від поля `registeredAt` чи `block.timestamp`. |
| 6 | `low-level-calls` | Informational | `Crowdfunding.withdrawFunds` (`Crowdfunding.sol:226`, `payable(creator).call{value: amount}("")`) | **Навмисне безпечне рішення.** `.call` є рекомендованим стандартом після EIP-1884 (сумісність зі смарт-гаманцями); виклик захищений CEI (`state = PaidOut` до виклику), `nonReentrant` і перевіркою `!success`. |
| 7 | `low-level-calls` | Informational | `Crowdfunding.claimRefund` (`Crowdfunding.sol:246`, `payable(msg.sender).call{value: contributed}("")`) | **Навмисне безпечне рішення.** `_contributions[campaignId][msg.sender] = 0` виконується строго до `.call`, функція захищена `nonReentrant` і перевіряє `!success`. |

### Контрольний запуск Slither на `contracts/test/VulnerableCrowdfunding.sol`
Контрольний прогін Slither (`evidence/slither/slither-vulnerable.txt`) знайшов **6 зауважень**, підтвердивши здатність статичного аналізатора виявляти обидві критичні вразливості повторного входу, відсутні у виробничій версії:
- **`reentrancy-eth` (High)** у `VulnerableCrowdfunding.claimRefund(uint256)` (`VulnerableCrowdfunding.sol:101-114`): запис `contributions[campaignId][msg.sender] = 0` (рядок 112) після зовнішнього `.call` (рядок 109);
- **`reentrancy-events` (Low, confidence: Medium)** у `VulnerableCrowdfunding.claimRefund(uint256)`: емісія `RefundClaimed` (рядок 113) після зовнішнього `.call` (рядок 109);
- а також 3 зауваження `timestamp` (рядки 55, 76, 90) та 1 `low-level-calls` (рядок 109).
