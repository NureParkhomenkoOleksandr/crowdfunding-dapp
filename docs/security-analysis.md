# Аналіз безпеки, демонстрація атаки та оптимізація газу — CrowdFund dApp

Усі наведені нижче метрики, логи, звіти покриття, результати Slither та заміри газу отримані в результаті фактичного виконання команд у локальному середовищі. Оригінальні артефакти збережено у каталозі `evidence/`.

---

## 1. Архітектурні заходи безпеки
1. **Checks-Effects-Interactions (CEI):** у функціях `withdrawFunds`, `claimRefund` та `claimReward` контракту `contracts/Crowdfunding.sol` усі перевірки (`Checks`) та оновлення стану (`Effects`: зміна стану на `PaidOut`, обнулення `_contributions[campaignId][msg.sender] = 0`, фіксація `_rewardClaimed[campaignId][msg.sender] = true`) та емісія подій виконуються строго **до** зовнішніх викликів (`call{value: ...}("")` або `rewardToken.mint(...)`).
2. **Pull Payments:** автор кампанії (`withdrawFunds`) та вкладники (`claimRefund`, `claimReward`) самостійно ініціюють отримання коштів/токенів окремими транзакціями. Жодна функція не виконує push-розсилку коштів у циклі.
3. **Захист від повторного входу:** OpenZeppelin `ReentrancyGuard` (`nonReentrant`) застосовано до `withdrawFunds`, `claimRefund` і `claimReward`.
4. **Рольовий контроль доступу:** OpenZeppelin `AccessControl` (`DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`, `MINTER_ROLE`) у трьох контрактах + міжконтрактна перевірка `creatorRegistry.isActiveCreator(msg.sender)`.
5. **Аварійна зупинка:** OpenZeppelin `Pausable` (`whenNotPaused`) блокує критичні функції створення кампаній, внесків, фіналізації, виведення, повернень, карбування та переказу токенів у разі інциденту.
6. **Безпечна робота з ETH:** у `Crowdfunding.sol` відсутні `receive()` / `fallback()`, щоб сторонні перекази не порушували інваріант балансу; виплати здійснюються через `call{value: amount}("")` із перевіркою результату `if (!success) revert EthTransferFailed(...)`.
7. **Ізоляція вразливого коду:** навчальний контракт `contracts/test/VulnerableCrowdfunding.sol` та атакувальник `contracts/test/ReentrancyAttacker.sol` ізольовані у `contracts/test/` і повністю виключені зі скрипту розгортання `scripts/deploy.ts`.

---

## 2. Демонстрація атаки Reentrancy (Вразлива vs Виправлена версія)

- **Вразливий контракт:** `contracts/test/VulnerableCrowdfunding.sol` (`claimRefund` виконує зовнішній `call{value: amount}("")` **до** обнулення `contributions[campaignId][msg.sender] = 0` і не має `ReentrancyGuard`).
- **Контракт-атакувальник:** `contracts/test/ReentrancyAttacker.sol` (`attack(campaignId)` викликає `claimRefund`, а в `receive()` повторно входить у `claimRefund`, доки баланс цільового контракту `>= attackAmount`).
- **Автоматичний тест:** `test/ReentrancyAttack.test.ts` (повний лог у `evidence/tests/test-results.txt`).

### Фактичні результати тестів атаки
| Сценарій | Початковий баланс контракту | Внесок жертви | Внесок атакувальника | Результат `attacker.attack(1)` | Баланс контракту після | Баланс атакувальника після | Кошти жертви |
|---|---:|---:|---:|---|---:|---:|---|
| **Вразливий `VulnerableCrowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Успішна атака** (`reentrancyCount = 3`) | **0.0 ETH** | **4.0 ETH** | **Викрадено** (повернення жертви падає з `EthTransferFailed`) |
| **Виробничий `Crowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Відбито** (revert `EthTransferFailed`, обгорнутий `ReentrancyGuardReentrantCall`) | **4.0 ETH** | **0.0 ETH** | **У безпеці** (жертва успішно повернула свої 3.0 ETH) |

---

## 3. Тестування та покриття коду

- **Загальна кількість автоматичних тестів:** **52 тести** (`test/CreatorRegistry.test.ts` — 13, `test/RewardToken.test.ts` — 8, `test/Crowdfunding.test.ts` — 24, `test/ReentrancyAttack.test.ts` — 2, `test/IpfsAndIndexer.test.ts` — 5) + **10 браузерних E2E-сценаріїв Playwright** (`e2e/frontend.e2e.ts`). Усі **52/52** та **10/10** пройшли (`evidence/tests/test-results.txt`, `evidence/e2e/playwright-e2e-results.txt`).
- **Звіт `solidity-coverage` v0.8.17** (`evidence/coverage/coverage-report.txt`):

| Контракт | % Stmts | % Branch | % Funcs | % Lines | Непокриті рядки |
|---|---:|---:|---:|---:|---|
| `CreatorRegistry.sol` | 100.00% | 100.00% | 100.00% | 100.00% | — |
| `Crowdfunding.sol` | 100.00% | 98.11% | 100.00% | 100.00% | — |
| `RewardToken.sol` | 100.00% | 100.00% | 100.00% | 100.00% | — |
| **Усього (виробничі контракти)** | **100.00%** | **98.81%** | **100.00%** | **100.00%** | — |

Вимога методички (**>= 90% рядків і гілок**) перевиконана за обома метриками.

---

## 4. Статичний аналіз Slither

Запущено **Slither 0.11.6** (102 детектори, `solc 0.8.24`) окремо для виробничих контрактів та для демонстраційного вразливого контракту:
- Повні звіти: `evidence/slither/slither-production.txt`, `evidence/slither/slither-production.json`, `evidence/slither/slither-vulnerable.txt`, `evidence/slither/slither-vulnerable.json`.

### 4.1. Виробничі контракти (`CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol`)
- **High:** `0`
- **Medium:** `0`
- **Reentrancy:** `0`
- **Low:** `5` (`timestamp`)
- **Informational:** `2` (`low-level-calls`)

#### Розбір кожного із 7 зауважень Slither
| # | Детектор | Рівень | Розташування | Причина та рішення |
|---|---|---|---|---|
| 1 | `timestamp` | Low | `Crowdfunding.createCampaign` (`Crowdfunding.sol:138`, `deadline <= block.timestamp`) | **Прийнятий компроміс (не проблема).** Дедлайни краудфандингових кампаній вимірюються годинами/днями, тоді як дрейф `block.timestamp` валідаторів PoS Ethereum становить ~12 секунд. Точність до секунд для дедлайнів кампаній не є критичною. |
| 2 | `timestamp` | Low | `Crowdfunding.contribute` (`Crowdfunding.sol:171`, `block.timestamp >= deadline`) | **Прийнятий компроміс (не проблема).** Те саме обґрунтування: 12-секундне вікно блоку не створює економічно значущого вектора атаки для багатоденних або багатогодинних зборів. |
| 3 | `timestamp` | Low | `Crowdfunding.finalizeCampaign` (`Crowdfunding.sol:199`, `block.timestamp < deadline`) | **Прийнятий компроміс (не проблема).** Після настання дедлайну будь-який учасник може викликати фіналізацію; незначний зсув мітки часу блоку не дозволяє змінити підсумок збору на користь зловмисника. |
| 4 | `timestamp` | Low | `CreatorRegistry.isActiveCreator` (`CreatorRegistry.sol:119`) | **Хибне спрацювання (False Positive).** Taint-аналіз Slither позначає всю структуру `CreatorProfile` як залежну від часу через поле `registeredAt = uint64(block.timestamp)`, хоча функція читає виключно булеве поле `.active` та `hasRole(CREATOR_ROLE, account)`. |
| 5 | `timestamp` | Low | `CreatorRegistry.getCreator` (`CreatorRegistry.sol:125`) | **Хибне спрацювання (False Positive).** Аналогічно до п. 4: перевірка `profile.account == address(0)` не залежить від поля `registeredAt` чи `block.timestamp`. |
| 6 | `low-level-calls` | Informational | `Crowdfunding.withdrawFunds` (`Crowdfunding.sol:226`, `payable(creator).call{value: amount}("")`) | **Навмисне безпечне рішення.** Використання `.call` замість застарілих `.transfer()` / `.send()` відповідає сучасним рекомендаціям Ethereum після EIP-1884 (підтримка смарт-гаманців). Захищено CEI (`state = PaidOut` до виклику), `nonReentrant` та перевіркою `if (!success) revert EthTransferFailed(...)`. |
| 7 | `low-level-calls` | Informational | `Crowdfunding.claimRefund` (`Crowdfunding.sol:246`, `payable(msg.sender).call{value: contributed}("")`) | **Навмисне безпечне рішення.** Аналогічно до п. 6: `_contributions[campaignId][msg.sender] = 0` виконується строго до `.call`, функція захищена `nonReentrant` і перевіряє `success`. |

### 4.2. Контрольний запуск Slither на `VulnerableCrowdfunding.sol`
На ізольованому вразливому контракті Slither негайно виявив критичні вразливості, які відсутні у виробничій версії:
- **`reentrancy-eth` (High)** у `VulnerableCrowdfunding.claimRefund(uint256)` — зміна `contributions[campaignId][msg.sender] = 0` після зовнішнього `.call`.
- **`reentrancy-events` (Low, confidence: Medium)** у `VulnerableCrowdfunding.claimRefund(uint256)` — емісія `RefundClaimed` після зовнішнього `.call`.

---

## 5. Звіт про витрати газу та оптимізації («до і після»)

Компілятор: **Solidity `0.8.24`**, `optimizer: true`, `runs: 200`, `evmVersion: "shanghai"`.
Повні логи: `evidence/gas/hardhat-gas-report.txt`, `evidence/gas/gas-optimization-comparison.md`, `evidence/gas/gas-optimization-comparison.json`.

### 5.1. Витрати газу виробничих контрактів (`hardhat-gas-reporter`)
| Контракт | Метод / Розгортання | Min (gas) | Max (gas) | Avg (gas) |
|---|---|---:|---:|---:|
| `CreatorRegistry` | Deployment | — | — | 1,331,259 |
| `CreatorRegistry` | `registerCreator` | 218,300 | 235,532 | 229,778 |
| `CreatorRegistry` | `setCreatorStatus` | 37,983 | 59,968 | 47,405 |
| `CreatorRegistry` | `updateCreatorMetadata` | — | — | 46,991 |
| `CreatorRegistry` | `pause` / `unpause` | 25,078 | 47,086 | 47,086 / 25,078 |
| `RewardToken` | Deployment | — | — | 860,967 |
| `RewardToken` | `mint` | 40,481 | 74,681 | 67,841 |
| `RewardToken` | `transfer` | — | — | 53,800 |
| `Crowdfunding` | Deployment | 1,823,708 | 1,823,720 | 1,823,716 |
| `Crowdfunding` | `createCampaign` | 153,927 | 171,027 | 164,095 |
| `Crowdfunding` | `claimReward` | 96,115 | 113,255 | 107,538 |
| `Crowdfunding` | `contribute` | 40,922 | 74,365 | 57,831 |
| `Crowdfunding` | `withdrawFunds` | — | — | 44,632 |
| `Crowdfunding` | `claimRefund` | — | — | 39,897 |
| `Crowdfunding` | `finalizeCampaign` | 35,659 | 54,027 | 36,257 |

### 5.2. Дві реалізовані оптимізації газу (відтворюваний бенчмарк `npm run gas:benchmark`)

1. **Оптимізація № 1 — Пакування полів структури зберігання (Storage Struct Packing):**
   - *До (`CrowdfundingBaseline`):* поля `Campaign` мали тип `uint256` та займали 6 фіксованих 32-байтових слотів + динамічний `string metadataCid`.
   - *Після (`CrowdfundingOpt1`):* структура упакована у **2 фіксовані слоти** (`Slot 0`: `address creator` [20B] + `uint64 deadline` [8B] + `CampaignState state` [1B] = 29B; `Slot 1`: `uint96 goal` [12B] + `uint96 totalRaised` [12B] + `uint32 contributorCount` [4B] = 28B) + динамічний `metadataCid`, а мапінг внесків звужено до `uint96` (місткість ~79 млрд ETH). Це суттєво зменшило кількість дорогих операцій `SSTORE` (20,000 gas за холодний слот) та `SLOAD`.
2. **Оптимізація № 2 — Кешування читань storage у пам'яті/стеку, `calldata` для `metadataCid` та `unchecked` для математично безпечної арифметики:**
   - *До (`CrowdfundingOpt1`):* `string memory metadataCid` (зайве копіювання з calldata в memory), повторні звернення до `campaigns[campaignId].*`, стандартні перевірені інкременти лічильників циклів та перевірених сум.
   - *Після (`Crowdfunding` — фінальна виробнича версія):* `string calldata metadataCid`, локальні змінні-кеші для полів структури (`Campaign storage campaign = _campaigns[campaignId]`), `unchecked` лише для перевірених або обмежених інкрементів (`++i`, `++_campaignCount`, попередньо провалідована сума `uint96`).

#### Таблиця «До і Після» (реальні виміри на Hardhat EVM, `solc 0.8.24`)
| Операція | Baseline (gas) | + Опт. 1: Пакування (gas) | Дельта Опт. 1 | Фінал: Опт. 1 + Опт. 2 (gas) | Дельта Опт. 2 | Загальна економія |
|---|---:|---:|---:|---:|---:|---:|
| Deployment (`Crowdfunding`) | 1,841,474 | 1,950,914 | +109,440 (+5.94%) | **1,823,720** | −127,194 (−6.52%) | **−17,754 (−0.96%)** |
| `createCampaign` (1-ша кампанія) | 199,812 | 171,299 | −28,513 (−14.27%) | **171,027** | −272 (−0.16%) | **−28,785 (−14.41%)** |
| `createCampaign` (2-га кампанія) | 182,712 | 154,199 | −28,513 (−15.61%) | **153,927** | −272 (−0.18%) | **−28,785 (−15.75%)** |
| `contribute` (1-й внесок) | 100,028 | 59,734 | −40,294 (−40.28%) | **58,325** | −1,409 (−2.36%) | **−41,703 (−41.69%)** |
| `contribute` (повторний внесок) | 43,505 | 41,991 | −1,514 (−3.48%) | **40,922** | −1,069 (−2.55%) | **−2,583 (−5.94%)** |
| `finalizeCampaign` | 57,270 | 36,129 | −21,141 (−36.91%) | **35,659** | −470 (−1.30%) | **−21,611 (−37.74%)** |
| `withdrawFunds` | 46,989 | 44,941 | −2,048 (−4.36%) | **44,632** | −309 (−0.69%) | **−2,357 (−5.02%)** |
| `claimReward` | 113,625 | 113,683 | +58 (+0.05%) | **113,255** | −428 (−0.38%) | **−370 (−0.33%)** |
| `claimRefund` | 39,834 | 39,902 | +68 (+0.17%) | **39,897** | −5 (−0.01%) | +63 (+0.16%) |
| `getCampaigns(0, 5)` (view estimate) | 132,657 | 90,994 | −41,663 (−31.41%) | **90,534** | −460 (−0.51%) | **−42,123 (−31.75%)** |

**Висновок щодо оптимізацій:** найдорожчими функціями є `createCampaign` (створення нової кампанії та запис CID у storage) і `contribute` (перший внесок). Пакування структури дало найбільший виграш на `contribute` (−40.28%), `finalizeCampaign` (−36.91%), `getCampaigns` (−31.41%) і `createCampaign` (−15.61%), а оптимізація кешування/`calldata`/`unchecked` додатково зменшила виконання і повністю компенсувала накладні витрати бітового маскування на деплой (−127,194 gas).
