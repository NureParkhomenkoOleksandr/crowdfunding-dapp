# Матеріали для звіту з Практичного заняття № 2 — CrowdFund dApp

Цей документ містить повністю структуровані матеріали для оформлення звіту та підготовки до захисту Практичного заняття № 2 з дисципліни **«Технологія блокчейн та машинне навчання»** (варіант **A — Краудфандинг із поверненням коштів**). Усі числові метрики, адреси контрактів (Localhost та Ethereum Sepolia), посилання на верифікований код Etherscan, результати тестів, покриття, статичного аналізу Slither та виміри газу взято безпосередньо з перевірених артефактів у каталозі `evidence/`.

---

## 1. Титульна інформація та мета роботи

- **Назва проєкту:** CrowdFund dApp — децентралізована платформа краудфандингу з гарантованим поверненням коштів та ERC-20 винагородами.
- **Дисципліна:** Технологія блокчейн та машинне навчання.
- **Практичне заняття:** № 2 («Смарт-контракти та dApp»).
- **Обраний варіант:** **Варіант A — «Краудфандинг із поверненням коштів»**.
- **Обрані додаткові завдання (рівно 2):**
  1. Зберігання метаданих кампаній в **IPFS** із фіксацією у блокчейні виключно ідентифікатора **CIDv1** (`bafkrei...`).
  2. Власний **мінімальний індексатор подій** (історична + жива синхронізація, дедуплікація) та відображення історії операцій у вебінтерфейсі.
- **Технологічний стек:** Solidity `0.8.24` (`evmVersion: "shanghai"`, optimizer `runs: 200`), Hardhat `2.30.0`, OpenZeppelin Contracts `5.6.1`, TypeScript `5.9.3`, ethers.js `6.17.0`, Vite + Vanilla JavaScript, Slither `0.11.6`, `solidity-coverage 0.8.17`.
- **Посилання на репозиторій проєкту:** `[Вставити публічне посилання на GitHub / Google Диск перед здачею]`

### Мета роботи
Спроєктувати, реалізувати, перевірити на безпеку, оптимізувати за газом і розгорнути повноцінний децентралізований застосунок (**CrowdFund dApp**), що складається з трьох взаємопов'язаних виробничих смарт-контрактів на Solidity (включно з ERC-20 токеном винагород), демонстрації та відбиття атаки повторного входу (Reentrancy), інфраструктури IPFS-метаданих, мінімального індексатора подій та зручного вебінтерфейсу з інтеграцією MetaMask.

---

## 2. Опис предметної області та 8 користувацьких сценаріїв

### Предметна область
У класичному краудфандингу вкладники змушені довіряти централізованому посереднику, який зберігає зібрані кошти, перевіряє умови досягнення цілі та ініціює повернення у разі провалу збору. **CrowdFund dApp** переносить ці гарантії на рівень незмінної логіки смарт-контрактів Ethereum:
- створювати кампанії можуть лише авторизовані та активні автори з реєстру `CreatorRegistry`;
- кошти вкладників (ETH) утримуються на балансі контракту `Crowdfunding` до настання дедлайну;
- якщо після дедлайну зібрана сума `totalRaised >= goal`, кампанія фіналізується як **Успішна (`Successful`)**: автор самостійно забирає зібрані ETH (схема **Pull Payment**), а кожен вкладник може отримати ERC-20 токени винагороди **CrowdFund Reward (`CFR`)** пропорційно своєму внеску (`contribution * rewardRate`);
- якщо після дедлайну `totalRaised < goal`, кампанія фіналізується як **Провалена (`Failed`)**: кожен вкладник самостійно забирає точну суму свого внеску через `claimRefund`;
- у разі інциденту безпеки адміністратор може негайно активувати аварійну зупинку (`pause()`).

### Користувацькі сценарії (8 сценаріїв)
1. **Реєстрація автора кампанії (Admin):** Адміністратор реєструє нового автора в `CreatorRegistry.registerCreator(creator, name, metadataCid)`. Автор отримує запис профілю зі статусом `active = true` та роль `CREATOR_ROLE`.
2. **Створення кампанії з метаданими в IPFS (Creator):** Активний автор завантажує JSON-опис кампанії (назва, опис, категорія, часова мітка) через IPFS-сервіс, отримує специфікаційний `CIDv1` і викликає `Crowdfunding.createCampaign(goal, deadline, metadataCid)`. У блокчейні зберігається лише рядок `metadataCid`, а кампанія переходить у стан `Active`.
3. **Фінансування кампанії вкладниками (Backer):** Один або кілька вкладників надсилають ETH через `Crowdfunding.contribute(campaignId)` до настання дедлайну (`block.timestamp < deadline`). Внески накопичуються у `_contributions[campaignId][backer]`, збільшуються `totalRaised` і кількість унікальних вкладників `contributorCount`.
4. **Фіналізація успішної кампанії після дедлайну (Будь-який учасник):** Після досягнення `block.timestamp >= deadline` будь-який користувач викликає `finalizeCampaign(campaignId)`. За умови `totalRaised >= goal` стан переходить у `Successful`.
5. **Самостійне виведення зібраних коштів автором (Creator — Pull Payment):** Автор успішної кампанії викликає `withdrawFunds(campaignId)`. Контракт спершу переводить кампанію в стан `PaidOut` (CEI), емітує `FundsWithdrawn`, і лише після цього переказує `totalRaised` ETH через `call`. Повторне виведення заблоковане станом `PaidOut`.
6. **Отримання ERC-20 винагороди вкладником (Backer):** Вкладник успішної кампанії (у стані `Successful` або `PaidOut`) викликає `claimReward(campaignId)`. Контракт фіксує `_rewardClaimed[campaignId][msg.sender] = true` і через `IRewardToken.mint(...)` карбує `contributed * rewardRate` токенів `CFR` на адресу вкладника.
7. **Провал кампанії та повернення коштів (Backer — Pull Payment):** Якщо після дедлайну `totalRaised < goal`, `finalizeCampaign(campaignId)` переводить кампанію у стан `Failed`. Кожен вкладник незалежно викликає `claimRefund(campaignId)`: контракт спершу обнуляє `_contributions[campaignId][msg.sender] = 0`, емітує `RefundClaimed`, а потім повертає ETH через `call`.
8. **Аварійна зупинка та блокування неавторизованих дій (Admin / Security):** У критичній ситуації власник `PAUSER_ROLE` викликає `pause()`, блокуючи всі критичні функції запису до виклику `unpause()`. Деактивація автора (`setCreatorStatus(creator, false)`) позбавляє його права створювати нові кампанії, не блокуючи повернення чи виплати за чинними кампаніями.

---

## 3. Архітектура системи та діаграма компонентів

Система побудована за принципом чіткого розподілу відповідальності. Три виробничі смарт-контракти взаємодіють виключно через інтерфейси (`contracts/interfaces/ICreatorRegistry.sol`, `IRewardToken.sol`, `ICrowdfunding.sol`). Вебінтерфейс читає стан і надсилає транзакції безпосередньо в блокчейн через `ethers.js v6` + MetaMask, а також звертається до легковагого Node.js-сервісу, що об'єднує індексатор подій та IPFS-шлюз.

```mermaid
flowchart LR
    UI["Web UI (Vite + Vanilla JS + MetaMask)"]
    IDX["Event Indexer & IPFS Gateway (Node.js :4000)"]
    IPFS["IPFS Storage (CIDv1: Pinata / Kubo / Local)"]
    CF["Crowdfunding.sol"]
    CR["CreatorRegistry.sol"]
    RT["RewardToken.sol (ERC-20 CFR)"]

    UI -->|"MetaMask TX / RPC Reads"| CF
    UI -->|"MetaMask TX / RPC Reads"| CR
    UI -->|"Read CFR Balance"| RT
    UI -->|"POST /api/ipfs & GET /ipfs/:cid"| IDX
    UI -->|"GET /api/events & GET /health"| IDX
    IDX -->|"Pin / Fetch by CIDv1"| IPFS
    IDX -->|"getLogs backfill + Live Polling"| CF
    IDX -->|"getLogs backfill + Live Polling"| CR
    IDX -->|"getLogs backfill + Live Polling"| RT
    CF -->|"ICreatorRegistry.isActiveCreator()"| CR
    CF -->|"IRewardToken.mint()"| RT
```

---

## 4. Діаграма станів головного контракту `Crowdfunding` та інваріанти

```mermaid
stateDiagram-v2
    [*] --> Active : createCampaign() [active creator, goal > 0, deadline > now]
    Active --> Active : contribute() [block.timestamp < deadline, msg.value > 0]
    Active --> Successful : finalizeCampaign() [block.timestamp >= deadline && totalRaised >= goal]
    Active --> Failed : finalizeCampaign() [block.timestamp >= deadline && totalRaised < goal]
    Successful --> PaidOut : withdrawFunds() [msg.sender == creator, CEI + nonReentrant]
    Successful --> Successful : claimReward() [backer, !rewardClaimed]
    PaidOut --> PaidOut : claimReward() [backer, !rewardClaimed]
    Failed --> Failed : claimRefund() [backer, contribution > 0, CEI + nonReentrant]
```

### Інваріанти переходів і балансу
1. **Монотонність та незворотність станів:** дозволено лише гілки `Active -> Successful -> PaidOut` та `Active -> Failed`. Повернення до `Active` або повторна фіналізація неможливі.
2. **Одноразовість фінансових операцій:**
   - `withdrawFunds` виконується рівно один раз (перехід `Successful -> PaidOut`);
   - `claimRefund` обнуляє `_contributions[campaignId][msg.sender] = 0` до переказу ETH;
   - `claimReward` встановлює `_rewardClaimed[campaignId][msg.sender] = true` до виклику `rewardToken.mint`.
3. **Закон збереження балансу ETH:** у будь-який момент `address(crowdfunding).balance` точно дорівнює сумі `totalRaised` усіх кампаній у станах `Active` і `Successful` плюс сума неповернутих внесків у кампаніях зі станом `Failed`. У контракті навмисно відсутні `receive()` і `fallback()`, що унеможливлює випадкові прямі перекази ETH.

---

## 5. Детальний опис виробничих смарт-контрактів та таблиця функцій

1. **`contracts/CreatorRegistry.sol`** (`AccessControl`, `Pausable`, `ICreatorRegistry`) — реєстр верифікованих авторів кампаній. Зберігає `mapping(address => CreatorProfile)` та масив адрес `_creatorList` для пагінованого читання `getCreators(offset, limit)` із жорстким лімітом `MAX_PAGE_SIZE = 50`.
2. **`contracts/RewardToken.sol`** (`ERC20`, `AccessControl`, `Pausable`, `IRewardToken`) — стандартний ERC-20 токен винагород **CrowdFund Reward (`CFR`)** з 18 десятковими знаками. Право емісії (`MINTER_ROLE`) під час розгортання надається виключно контракту `Crowdfunding`. Перевизначений `_update` гарантує блокування як карбування, так і переказів у режимі паузи.
3. **`contracts/Crowdfunding.sol`** (`AccessControl`, `Pausable`, `ReentrancyGuard`, `ICrowdfunding`) — головний контракт управління життєвим циклом кампаній, внесків, виплат, повернень та винагород. Використовує упаковану структуру `Campaign` (2 фіксовані 32-байтові слоти + динамічний `metadataCid`), `immutable`-посилання на `ICreatorRegistry`, `IRewardToken` і `rewardRate`, а також пагінацію `getCampaigns(offset, limit)` (`MAX_PAGE_SIZE = 50`).

### 5.1. Таблиця публічних функцій `CreatorRegistry.sol`
| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `registerCreator(address creator, string calldata name, string calldata metadataCid)` | `DEFAULT_ADMIN_ROLE` (`whenNotPaused`) | Створює `_creators[creator]`, додає адресу у `_creatorList`, надає `CREATOR_ROLE` | `CreatorRegistered`, `RoleGranted` | `ZeroAddress`, `EmptyName`, `EmptyMetadataCid`, `CreatorAlreadyRegistered`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `setCreatorStatus(address creator, bool active)` | `DEFAULT_ADMIN_ROLE` (`whenNotPaused`) | Змінює `profile.active`, надає або відкликає `CREATOR_ROLE` | `CreatorStatusUpdated`, `RoleGranted`/`RoleRevoked` | `CreatorNotFound`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `updateCreatorMetadata(string calldata metadataCid)` | Активний автор (`CREATOR_ROLE`, `whenNotPaused`) | Оновлює `profile.metadataCid` | `CreatorMetadataUpdated` | `CreatorNotFound`, `CreatorInactive`, `EmptyMetadataCid`, `EnforcedPause` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає стан `Pausable` | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause`/`ExpectedPause` |
| `isActiveCreator(address account)` | Будь-хто (`view`) | — | — | — |
| `getCreator(address creator)` | Будь-хто (`view`) | — | — | `CreatorNotFound` |
| `getCreators(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |
| `creatorCount()` | Будь-хто (`view`) | — | — | — |

### 5.2. Таблиця публічних функцій `RewardToken.sol`
| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `mint(address to, uint256 amount)` | `MINTER_ROLE` (`whenNotPaused`) | Збільшує `balanceOf[to]` і `totalSupply` на `amount` | `Transfer`, `RewardsMinted` | `ZeroAddress`, `ZeroAmount`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `pause()` / `unpause()` | `DEFAULT_ADMIN_ROLE` | Блокує/відновлює `_update` (мінт і перекази) | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause`/`ExpectedPause` |
| Стандартні ERC-20 (`transfer`, `approve`, `transferFrom`, `balanceOf`, `totalSupply`, `allowance`) | Будь-хто (зміни блокуються при `paused`) | Баланси та ліміти дозволів ERC-20 | `Transfer`, `Approval` | `ERC20InsufficientBalance`, `ERC20InsufficientAllowance`, `EnforcedPause` |

### 5.3. Таблиця публічних функцій `Crowdfunding.sol`
| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `createCampaign(uint96 goal, uint64 deadline, string calldata metadataCid)` | Активний автор (`ICreatorRegistry.isActiveCreator`, `whenNotPaused`) | Інкрементує `_campaignCount`, записує `_campaigns[id]` зі станом `Active` | `CampaignCreated` | `NotActiveCreator`, `InvalidGoal`, `InvalidDeadline`, `EmptyMetadataCid`, `EnforcedPause` |
| `contribute(uint256 campaignId)` (`payable`) | Будь-який користувач (`whenNotPaused`) | Збільшує `_contributions[id][msg.sender]`, `totalRaised`, за потреби `contributorCount` | `ContributionReceived` | `CampaignNotFound`, `ZeroContribution`, `AmountExceedsLimit`, `InvalidCampaignState`, `CampaignDeadlinePassed`, `EnforcedPause` |
| `finalizeCampaign(uint256 campaignId)` | Будь-який користувач (`whenNotPaused`) | Переводить `campaign.state` з `Active` у `Successful` або `Failed` | `CampaignFinalized` | `CampaignNotFound`, `InvalidCampaignState`, `CampaignStillActive`, `EnforcedPause` |
| `withdrawFunds(uint256 campaignId)` | Лише `campaign.creator` (`whenNotPaused`, `nonReentrant`) | Змінює `campaign.state = PaidOut`, переказує `totalRaised` ETH автору через `call` | `FundsWithdrawn` | `CampaignNotFound`, `NotCampaignCreator`, `InvalidCampaignState`, `EthTransferFailed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `claimRefund(uint256 campaignId)` | Вкладник проваленої кампанії (`whenNotPaused`, `nonReentrant`) | Обнуляє `_contributions[id][msg.sender] = 0`, повертає ETH вкладнику через `call` | `RefundClaimed` | `CampaignNotFound`, `InvalidCampaignState`, `NothingToRefund`, `EthTransferFailed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `claimReward(uint256 campaignId)` | Вкладник успішної/виплаченої кампанії (`whenNotPaused`, `nonReentrant`) | Фіксує `_rewardClaimed[id][msg.sender] = true`, викликає `rewardToken.mint(...)` | `RewardClaimed`, `Transfer`, `RewardsMinted` | `CampaignNotFound`, `InvalidCampaignState`, `NoContribution`, `RewardAlreadyClaimed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає аварійну зупинку | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause`/`ExpectedPause` |
| `getCampaign(uint256 campaignId)` | Будь-хто (`view`) | — | — | `CampaignNotFound` |
| `getCampaigns(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |
| `getContribution`, `hasClaimedReward`, `campaignCount` | Будь-хто (`view`) | — | — | — |

### 5.4. Ключові фрагменти коду з поясненням CEI та Pull Payments

#### `withdrawFunds` (`contracts/Crowdfunding.sol`, рядки 210–228)
```solidity
function withdrawFunds(uint256 campaignId) external whenNotPaused nonReentrant {
    // 1. CHECKS: валідація існування, автора та стану кампанії
    if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

    Campaign storage campaign = _campaigns[campaignId];
    address creator = campaign.creator;
    if (msg.sender != creator) revert NotCampaignCreator(campaignId, msg.sender);

    CampaignState currentState = campaign.state;
    if (currentState != CampaignState.Successful) {
        revert InvalidCampaignState(campaignId, CampaignState.Successful, currentState);
    }

    // 2. EFFECTS: незворотна зміна стану та емісія події ДО зовнішнього переказу
    uint256 amount = campaign.totalRaised;
    campaign.state = CampaignState.PaidOut;
    emit FundsWithdrawn(campaignId, creator, amount);

    // 3. INTERACTIONS: безпечний переказ ETH через call із перевіркою успіху
    (bool success, ) = payable(creator).call{value: amount}("");
    if (!success) revert EthTransferFailed(creator, amount);
}
```

#### `claimRefund` (`contracts/Crowdfunding.sol`, рядки 231–248)
```solidity
function claimRefund(uint256 campaignId) external whenNotPaused nonReentrant {
    // 1. CHECKS
    if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

    Campaign storage campaign = _campaigns[campaignId];
    CampaignState currentState = campaign.state;
    if (currentState != CampaignState.Failed) {
        revert InvalidCampaignState(campaignId, CampaignState.Failed, currentState);
    }

    uint256 contributed = _contributions[campaignId][msg.sender];
    if (contributed == 0) revert NothingToRefund(campaignId, msg.sender);

    // 2. EFFECTS: обнулення балансу вкладника ДО відправки ETH
    _contributions[campaignId][msg.sender] = 0;
    emit RefundClaimed(campaignId, msg.sender, contributed);

    // 3. INTERACTIONS: Pull Payment — вкладник забирає кошти самостійно
    (bool success, ) = payable(msg.sender).call{value: contributed}("");
    if (!success) revert EthTransferFailed(msg.sender, contributed);
}
```

#### `claimReward` (`contracts/Crowdfunding.sol`, рядки 251–271)
```solidity
function claimReward(uint256 campaignId) external whenNotPaused nonReentrant {
    // 1. CHECKS
    if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

    Campaign storage campaign = _campaigns[campaignId];
    CampaignState currentState = campaign.state;
    if (currentState != CampaignState.Successful && currentState != CampaignState.PaidOut) {
        revert InvalidCampaignState(campaignId, CampaignState.Successful, currentState);
    }

    uint256 contributed = _contributions[campaignId][msg.sender];
    if (contributed == 0) revert NoContribution(campaignId, msg.sender);
    if (_rewardClaimed[campaignId][msg.sender]) {
        revert RewardAlreadyClaimed(campaignId, msg.sender);
    }

    // 2. EFFECTS
    uint256 rewardAmount = contributed * rewardRate;
    _rewardClaimed[campaignId][msg.sender] = true;
    emit RewardClaimed(campaignId, msg.sender, rewardAmount);

    // 3. INTERACTIONS: міжконтрактний виклик через інтерфейс IRewardToken
    rewardToken.mint(msg.sender, rewardAmount);
}
```

#### `getCampaigns` з пагінацією (`contracts/Crowdfunding.sol`, рядки 290–312)
```solidity
function getCampaigns(
    uint256 offset,
    uint256 limit
) external view returns (CampaignView[] memory items, uint256 total) {
    if (limit == 0 || limit > MAX_PAGE_SIZE) revert InvalidPaginationLimit(limit);

    total = _campaignCount;
    if (offset >= total) {
        return (new CampaignView[](0), total);
    }

    uint256 remaining = total - offset;
    uint256 size = remaining < limit ? remaining : limit;
    items = new CampaignView[](size);

    for (uint256 i = 0; i < size; ) {
        uint256 id = offset + i + 1;
        items[i] = _toCampaignView(id, _campaigns[id]);
        unchecked {
            ++i;
        }
    }
}
```
Жорстке обмеження `MAX_PAGE_SIZE = 50` запобігає DoS через надмірний розмір вибірки та гарантує передбачувану вартість читання.

---

## 6. Таблиця ролей і прав доступу

У системі реалізовано **5 ролей** (3 бізнес-ролі + 2 спеціалізовані технічні ролі) на базі `OpenZeppelin AccessControl` та ончейн-стану внесків:

| Роль | Технічний ідентифікатор | Механізм призначення | Дозволені операції | Механізм перевірки |
|---|---|---|---|---|
| **Адміністратор (Admin)** | `DEFAULT_ADMIN_ROLE` (`0x00...00`) | Надається адресі `admin` у конструкторах `CreatorRegistry`, `RewardToken`, `Crowdfunding` | Реєстрація/деактивація авторів, керування ролями (`grantRole`/`revokeRole`), `pause`/`unpause` для `RewardToken` | Модифікатор `onlyRole(DEFAULT_ADMIN_ROLE)` |
| **Автор кампанії (Creator)** | `CREATOR_ROLE` + `CreatorProfile.active == true` | Призначається адміністратором через `CreatorRegistry.registerCreator(...)` або `setCreatorStatus(addr, true)` | Створення кампаній (`createCampaign`), оновлення власного CID профілю (`updateCreatorMetadata`), виведення зібраних коштів (`withdrawFunds`) | `creatorRegistry.isActiveCreator(msg.sender)` (міжконтрактно); `msg.sender == campaign.creator` при виплаті |
| **Вкладник (Backer)** | Динамічна доменна роль (`_contributions[id][account] > 0`) | Набувається автоматично після виклику `contribute(campaignId)` з `msg.value > 0` | Внесення ETH, фіналізація кампанії після дедлайну, повернення внеску (`claimRefund`), отримання ERC-20 винагороди (`claimReward`) | Перевірка `_contributions[id][msg.sender] > 0` та `!_rewardClaimed[id][msg.sender]` |
| **Оператор паузи (Pauser)** | `PAUSER_ROLE` (`keccak256("PAUSER_ROLE")`) | Надається `admin` у конструкторах `CreatorRegistry` і `Crowdfunding`, може бути делегована окремій адресі | Аварійна зупинка (`pause()`) та відновлення (`unpause()`) критичних операцій | Модифікатор `onlyRole(PAUSER_ROLE)` |
| **Емітент винагород (Minter)** | `MINTER_ROLE` (`keccak256("MINTER_ROLE")`) | Надається скриптом розгортання (`scripts/deploy.ts`) виключно адресі контракту `Crowdfunding` | Карбування (`RewardToken.mint`) токенів `CFR` для вкладників успішних кампаній | Модифікатор `onlyRole(MINTER_ROLE)` |

---

## 7. Опис реалізації додаткових завдань

### 7.1. Додаткове завдання № 1 — Зберігання метаданих кампаній в IPFS
- **Модуль:** `ipfs/ipfsService.ts`.
- **Канонічний формат JSON:** `{ schemaVersion: "1.0.0", title, description, category, image?, createdAt }` із детермінованим порядком полів (`serializeMetadata`).
- **Специфікація CIDv1:** функція `computeCidV1` формує бінарний заголовок CIDv1 (`version = 0x01`, `codec = 0x55 (raw)`, `multihash = 0x12 0x20 <SHA-256>`) і кодує його в RFC 4648 lowercase base32 з префіксом multibase `b`, отримуючи **`bafkrei...`** — повністю ідентичний виводу `ipfs add --cid-version=1 --raw-leaves`. При читанні виконується криптографічна перевірка цілісності (у разі підміни вмісту викидається `IpfsIntegrityError`).
- **Чесне розмежування режимів роботи:**
  - **`pinata` (реальний публічний IPFS):** завантажує JSON через Pinata REST API (`pinJSONToIPFS`, `cidVersion: 1`) із `PINATA_JWT` та віддає публічні шлюзові посилання (`https://gateway.pinata.cloud/ipfs/<CID>`). Рекомендований режим для Sepolia та захисту.
  - **`kubo` (реальний локальний вузол IPFS):** працює з контейнером IPFS Kubo (`POST /api/v0/add?cid-version=1&raw-leaves=true&pin=true`) і звіряє повернутий CID з локально обчисленим.
  - **`local` (офлайн CIDv1-сховище):** зберігає файли в `.ipfs-store/<cid>.json` та віддає через локальний HTTP-шлюз `/ipfs/:cid`. Використовується для повністю відтворюваних офлайн-тестів та локального E2E без зовнішніх залежностей, але не є публічною P2P-мережею IPFS.
- **Зберігання в блокчейні:** у `Crowdfunding.sol` зберігається виключно рядок `metadataCid` (жодних довгих описів чи медіа в storage контракту), що радикально економить газ.

### 7.2. Додаткове завдання № 2 — Мінімальний індексатор подій та історія операцій
- **Модулі:** `indexer/eventIndexer.ts`, `indexer/server.ts`.
- **Історичний backfill + жива синхронізація:** `EventIndexer` зчитує конфігурацію `deployments/<network>.json` (адреси, ABI, `deployBlock`), виконує початковий backfill через `provider.getLogs` чанками по 2000 блоків (`chunkSize = 2000`) за топіками 12 відстежуваних подій трьох контрактів (`Crowdfunding`: 8 подій, `CreatorRegistry`: 3 події, `RewardToken`: `RewardsMinted`), після чого опитує нові блоки з інтервалом `INDEXER_POLL_INTERVAL_MS` (за замовчуванням 2000 мс).
- **Дедуплікація та чекпоінт:** кожна подія ідентифікується унікальним ключем `${transactionHash.toLowerCase()}:${logIndex}` у `Map<string, IndexedEvent>`. Повторна синхронізація з блоку розгортання додає `0` дублікатів (підтверджено в `evidence/e2e/local-e2e-summary.json`: `firstSync.totalIndexed = 13`, `resyncFromDeployBlock.newlyIndexed = 0, totalIndexed = 13`). Стан зберігається атомарно в JSON-чекпоінт `.indexer-state.json` із перевіркою `chainId` і адрес контрактів.
- **HTTP API та інтеграція з UI:**
  - `GET /health` — статус мережі, `lastSyncedBlock`, `indexedEventsCount`, `ipfsMode`;
  - `GET /api/events?campaignId=&eventName=&actor=&limit=` — фільтрований список подій із часовими мітками блоків (`blockTimestamp`);
  - `POST /api/ipfs` та `GET /ipfs/:cid` — завантаження і читання метаданих кампаній;
  - Вебінтерфейс відображає ці події у вкладці **«Історія операцій»** з фільтрами за типом події, ID кампанії та адресою учасника, а також з прямим переходом «Історія кампанії →» із картки кожної кампанії.

---

## 8. Аналіз безпеки, демонстрація атаки Reentrancy та статичний аналіз Slither

### 8.1. Комплекс архітектурних заходів безпеки
- **Checks-Effects-Interactions (CEI):** у `withdrawFunds`, `claimRefund`, `claimReward` усі перевірки, зміни стану та події виконуються строго до зовнішніх викликів.
- **Pull Payments:** жодних циклів розсилки ETH або токенів; кожен отримувач ініціює виплату сам.
- **`ReentrancyGuard` (`nonReentrant`):** додатковий бар'єр на функціях із зовнішніми викликами.
- **`Pausable` (`whenNotPaused`):** аварійна зупинка всіх операцій запису в усіх трьох контрактах.
- **`AccessControl`:** гранулярне розмежування ролей без єдиної монолітної ролі `onlyOwner`.
- **Ізоляція вразливого коду:** `contracts/test/VulnerableCrowdfunding.sol` та `contracts/test/ReentrancyAttacker.sol` виключені зі скрипту `scripts/deploy.ts`.

### 8.2. Демонстрація атаки Reentrancy (вразлива vs виробнича версія)

#### Вразливий фрагмент (`contracts/test/VulnerableCrowdfunding.sol`, рядки 101–114)
```solidity
function claimRefund(uint256 campaignId) external {
    if (campaignId == 0 || campaignId > campaignCount) revert CampaignNotFound();
    if (campaigns[campaignId].state != CampaignState.Failed) revert CampaignNotFailed();

    uint256 amount = contributions[campaignId][msg.sender];
    if (amount == 0) revert NothingToRefund();

    // ВРАЗЛИВІСТЬ: зовнішній виклик виконується ДО обнулення contributions[campaignId][msg.sender]
    (bool success, ) = payable(msg.sender).call{value: amount}("");
    if (!success) revert EthTransferFailed();

    contributions[campaignId][msg.sender] = 0;
    emit RefundClaimed(campaignId, msg.sender, amount);
}
```

#### Хід атаки (`contracts/test/ReentrancyAttacker.sol`, тест `test/ReentrancyAttack.test.ts`)
1. Створюється кампанія з ціллю `10 ETH`. Жертва (чесний вкладник) вносить `3.0 ETH`, контракт-атакувальник `ReentrancyAttacker` вносить `1.0 ETH` (сумарний баланс контракту — `4.0 ETH`).
2. Після дедлайну кампанія фіналізується як `Failed` (`4.0 < 10.0 ETH`).
3. Атакувальник викликає `attacker.attack(1)` -> `claimRefund(1)`.
4. У вразливій версії `VulnerableCrowdfunding` надсилає `1.0 ETH` через `.call` **до** обнулення `contributions[1][attacker]`. У функції `receive()` атакувальник знову викликає `claimRefund(1)` (`reentrancyCount = 3`), поки на балансі не залишиться `0.0 ETH`. У результаті атакувальник викрадає всі **4.0 ETH** (включно з **3.0 ETH** жертви), а подальша спроба жертви повернути кошти падає з `EthTransferFailed`.
5. У виробничому `Crowdfunding.sol` та сама атака негайно **відбивається**: по-перше, `_contributions[1][attacker]` обнуляється **до** `.call`, по-друге, повторний вхід блокується модифікатором `nonReentrant` (`ReentrancyGuardReentrantCall`), через що `.call` повертає `false` і транзакція атакувальника відкочується з `EthTransferFailed`. Баланс контракту залишається `4.0 ETH`, а жертва успішно забирає свої `3.0 ETH`.

| Сценарій | Початковий баланс контракту | Внесок жертви | Внесок атакувальника | Результат `attacker.attack(1)` | Баланс контракту після | Баланс атакувальника після | Кошти жертви |
|---|---:|---:|---:|---|---:|---:|---|
| **Вразливий `VulnerableCrowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Успішна атака** (`reentrancyCount = 3`) | **0.0 ETH** | **4.0 ETH** | **Викрадено** (`EthTransferFailed` для жертви) |
| **Виробничий `Crowdfunding`** | 4.0 ETH | 3.0 ETH | 1.0 ETH | **Відбито** (revert `EthTransferFailed` через `ReentrancyGuardReentrantCall`) | **4.0 ETH** | **0.0 ETH** | **У безпеці** (жертва повернула 3.0 ETH) |

### 8.3. Повний розбір результатів Slither 0.11.6
Статичний аналіз виконано за допомогою **Slither 0.11.6** (102 детектори, `solc 0.8.24`). Повні звіти збережено у `evidence/slither/slither-production.{txt,json}` та `evidence/slither/slither-vulnerable.{txt,json}`.

- **Виробничі контракти (`CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol`):** `0 High`, `0 Medium`, `0 Reentrancy`, `5 Low (timestamp)`, `2 Informational (low-level-calls)` — усього 7 зауважень:

| # | Детектор | Рівень | Розташування | Пояснення та прийняте рішення |
|---|---|---|---|---|
| 1 | `timestamp` | Low | `Crowdfunding.createCampaign` (`Crowdfunding.sol:138`, `deadline <= block.timestamp`) | **Прийнятий компроміс.** Дедлайни краудфандингу вимірюються годинами/днями, тоді як похибка мітки часу слота PoS Ethereum становить ~12 секунд. Точність до секунд не є критичною. |
| 2 | `timestamp` | Low | `Crowdfunding.contribute` (`Crowdfunding.sol:171`, `block.timestamp >= deadline`) | **Прийнятий компроміс.** 12-секундний дрейф на межі дедлайну не створює економічної вразливості для багатогодинних/багатоденних зборів. |
| 3 | `timestamp` | Low | `Crowdfunding.finalizeCampaign` (`Crowdfunding.sol:199`, `block.timestamp < deadline`) | **Прийнятий компроміс.** Після дедлайну фіналізацію може викликати будь-хто; зсув на один слот не дає зловмиснику можливості викрасти кошти. |
| 4 | `timestamp` | Low | `CreatorRegistry.isActiveCreator` (`CreatorRegistry.sol:119`) | **Хибне спрацювання (False Positive).** Taint-аналіз Slither позначає всю структуру `CreatorProfile` через поле `registeredAt = uint64(block.timestamp)`, хоча функція читає лише булеве поле `.active` і `hasRole(CREATOR_ROLE, account)`. |
| 5 | `timestamp` | Low | `CreatorRegistry.getCreator` (`CreatorRegistry.sol:125`) | **Хибне спрацювання (False Positive).** Перевірка `profile.account == address(0)` не залежить від поля `registeredAt` чи `block.timestamp`. |
| 6 | `low-level-calls` | Informational | `Crowdfunding.withdrawFunds` (`Crowdfunding.sol:226`, `payable(creator).call{value: amount}("")`) | **Навмисне безпечне рішення.** `.call` рекомендований замість `.transfer()`/`.send()` після EIP-1884 (сумісність зі смарт-гаманцями); захищений CEI (`state = PaidOut` до виклику), `nonReentrant` і перевіркою `!success`. |
| 7 | `low-level-calls` | Informational | `Crowdfunding.claimRefund` (`Crowdfunding.sol:246`, `payable(msg.sender).call{value: contributed}("")`) | **Навмисне безпечне рішення.** `_contributions[id][msg.sender] = 0` виконується строго до `.call`, функція захищена `nonReentrant` і перевіряє `!success`. |

- **Контрольний запуск на `contracts/test/VulnerableCrowdfunding.sol`:** Slither виявив **6 зауважень**, зокрема дві критичні вразливості повторного входу, яких немає у виробничому коді:
  - **`reentrancy-eth` (High)** у `VulnerableCrowdfunding.claimRefund` (`VulnerableCrowdfunding.sol:101-114`): запис `contributions[campaignId][msg.sender] = 0` після `.call`;
  - **`reentrancy-events` (Medium)** у `VulnerableCrowdfunding.claimRefund`: емісія `RefundClaimed` після `.call`.

---

## 9. Результати автоматичного тестування та покриття коду

### 9.1. Модульні та інтеграційні тести (`npm test`)
Згідно з `evidence/tests/test-results.txt`, виконано **52 автоматичні тести** (вимога методички: >= 25 тестів) — **52/52 пройшли успішно** (~1 с):
- `test/CreatorRegistry.test.ts` — **13 тестів** (конструктор, реєстрація, деактивація/реактивація, оновлення метаданих, пагінація, пауза, всі випадки відмов);
- `test/RewardToken.test.ts` — **8 тестів** (метадані ERC-20, права `MINTER_ROLE`, `ZeroAddress`/`ZeroAmount`, пауза на мінт і `transfer`);
- `test/Crowdfunding.test.ts` — **24 тести** (повний життєвий цикл, межі часу `deadline - 1` / `deadline` через `time.increaseTo` і `setNextBlockTimestamp`, pull-виплати, pull-повернення, `claimReward`, `EthTransferFailed` для контракту-отримувача, що відхиляє ETH, пагінація, пауза всіх 6 функцій запису, інваріант збереження балансу ETH);
- `test/ReentrancyAttack.test.ts` — **2 тести** (підтвердження успішного спустошення `VulnerableCrowdfunding` та блокування тієї самої атаки у виробничому `Crowdfunding`);
- `test/IpfsAndIndexer.test.ts` — **5 тестів** (еталонний вектор IPFS CIDv1, завантаження/читання, виявлення пошкодження `IpfsIntegrityError`, розрізнення реальних режимів `kubo`/`pinata` та шлюзові fallback-переходи, backfill + live-синхронізація індексатора, дедуплікація, фільтрація та відновлення чекпоінта).

### 9.2. Браузерне E2E-тестування (Playwright + реальний IPFS Kubo `v0.43.1`)
Реалізовано та виконано автоматизований браузерний E2E-набір `e2e/frontend.e2e.ts` на базі **Playwright (`playwright-core 1.66.0`)** у реальному Chrome проти живої локальної ноди Hardhat (`127.0.0.1:8545`), реальних розгорнутих контрактів, **реального вузла IPFS Kubo `v0.43.1`** (`IPFS_MODE=kubo`, `127.0.0.1:5001` + шлюз `127.0.0.1:8088`), живого індексатора (`127.0.0.1:4000`) та Vite-фронтенду (`127.0.0.1:5173`) із EIP-1193 тестовим гаманцем, прив'язаним до реальних акаунтів Hardhat (запуск: `npm run test:e2e:browser`).
- **Результат (`evidence/e2e/playwright-e2e-results.txt` та `.json`):** **10/10 сценаріїв пройдено успішно** (`pageErrors = 0`, `consoleErrors = 0`), статус індексатора у UI підтвердив **`IPFS: kubo (мережа)`**, додатково пройдено ізольовану перевірку `npm run verify:kubo` (`evidence/ipfs/kubo-live-integration.{json,txt}`, `pinType=recursive`, шлюз + `/api/v0/cat`).
- Також виконано консольний локальний E2E-прогін від 4 акаунтів (`npm run demo:local`), зафіксований в `evidence/e2e/local-e2e-summary.json` та `evidence/e2e/demo-local.txt`.

### 9.3. Покриття коду (`solidity-coverage v0.8.17`)
Джерело: `evidence/coverage/coverage-report.txt` (вимога методички: >= 90% рядків і гілок):

| Контракт | % Stmts | % Branch | % Funcs | % Lines | Непокриті рядки |
|---|---:|---:|---:|---:|---|
| `CreatorRegistry.sol` | 100.00% | 100.00% | 100.00% | 100.00% | — |
| `Crowdfunding.sol` | 100.00% | 98.11% | 100.00% | 100.00% | — |
| `RewardToken.sol` | 100.00% | 100.00% | 100.00% | 100.00% | — |
| **Усього (виробничі контракти)** | **100.00%** | **98.81%** | **100.00%** | **100.00%** | — |

---

## 10. Порівняння витрат газу та оптимізації («до і після»)

Усі виміри виконано для **Solidity `0.8.24`**, `optimizer: true`, `runs: 200`, `evmVersion: "shanghai"`. Джерела: `evidence/gas/hardhat-gas-report.txt`, `evidence/gas/gas-optimization-comparison.md`.

### 10.1. Звіт `hardhat-gas-reporter` по всіх функціях виробничих контрактів
| Контракт | Метод / Розгортання | Min (gas) | Max (gas) | Avg (gas) | К-сть викликів |
|---|---|---:|---:|---:|---:|
| `CreatorRegistry` | **Deployment** (2.2% block limit) | — | — | **1,331,259** | — |
| `CreatorRegistry` | `registerCreator` | 218,300 | 235,532 | 229,778 | 21 |
| `CreatorRegistry` | `grantRole` | — | — | 51,530 | 1 |
| `CreatorRegistry` | `setCreatorStatus` | 37,983 | 59,968 | 47,405 | 7 |
| `CreatorRegistry` | `pause` | — | — | 47,086 | 5 |
| `CreatorRegistry` | `updateCreatorMetadata` | — | — | 46,991 | 2 |
| `CreatorRegistry` | `revokeRole` | — | — | 29,531 | 1 |
| `CreatorRegistry` | `unpause` | — | — | 25,078 | 2 |
| `RewardToken` | **Deployment** (1.4% block limit) | — | — | **860,967** | — |
| `RewardToken` | `mint` | 40,481 | 74,681 | 67,841 | 5 |
| `RewardToken` | `transfer` | — | — | 53,800 | 2 |
| `RewardToken` | `grantRole` | — | — | 51,491 | 4 |
| `RewardToken` | `pause` | — | — | 47,069 | 3 |
| `RewardToken` | `unpause` | — | — | 25,168 | 2 |
| `Crowdfunding` | **Deployment** (3.0% block limit) | 1,823,708 | 1,823,720 | **1,823,716** | — |
| `Crowdfunding` | `createCampaign` | 153,927 | 171,027 | 164,095 | 37 |
| `Crowdfunding` | `claimReward` | 96,115 | 113,255 | 107,538 | 12 |
| `Crowdfunding` | `contribute` | 40,922 | 74,365 | 57,831 | 38 |
| `Crowdfunding` | `grantRole` | — | — | 51,552 | 1 |
| `Crowdfunding` | `pause` | — | — | 47,042 | 2 |
| `Crowdfunding` | `withdrawFunds` | — | — | 44,632 | 11 |
| `Crowdfunding` | `claimRefund` | — | — | 39,897 | 14 |
| `Crowdfunding` | `finalizeCampaign` | 35,659 | 54,027 | 36,257 | 31 |
| `Crowdfunding` | `unpause` | — | — | 25,101 | 2 |

### 10.2. Таблиця двох реалізованих оптимізацій газу («до і після», `npm run gas:benchmark`)
1. **Оптимізація № 1 — Storage Struct Packing (`CrowdfundingOpt1`):** зменшення структури `Campaign` із 6 фіксованих слотів (по `uint256`) до **2 фіксованих слотів** (`Slot 0`: `address` 20B + `uint64` 8B + `uint8` 1B = 29B; `Slot 1`: `uint96` 12B + `uint96` 12B + `uint32` 4B = 28B) + динамічний `metadataCid`, а також звуження `_contributions` до `uint96` (~79 млрд ETH).
2. **Оптимізація № 2 — Кешування storage-полів у стеку/пам'яті, `string calldata` та `unchecked` для математично безпечної арифметики (`Crowdfunding` — фінал):** усунення зайвого копіювання `metadataCid` у memory, кешування посилань `Campaign storage campaign` та її полів у локальних змінних, застосування `unchecked` для інкрементів циклів та попередньо провалідованої суми `uint96`.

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

---

## 11. Розгортання контрактів (Localhost та Sepolia)

### 11.1. Локальна мережа Hardhat (`localhost`, `chainId: 31337`)
Джерело: `evidence/deploy/localhost-deployment.json`, `evidence/deploy/localhost-deploy.txt`.
- **Deployer / Admin:** `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`
- **Параметри:** `REWARD_TOKEN_NAME="CrowdFund Reward"`, `REWARD_TOKEN_SYMBOL="CFR"`, `REWARD_RATE=100`, `deployBlock=1`.

| Контракт | Адреса (Localhost `31337`) | Статус |
|---|---|---|
| `CreatorRegistry` | `0x5FbDB2315678afecb367f032d93F642f64180aa3` | Розгорнуто, перевірено локальним E2E |
| `RewardToken` | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | Розгорнуто, `MINTER_ROLE` передано `Crowdfunding` |
| `Crowdfunding` | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` | Розгорнуто, підключено до реєстру та токена |

### 11.2. Публічна тестова мережа Ethereum Sepolia (`sepolia`, `chainId: 11155111`)
Джерела: `evidence/deploy/sepolia-deployment.json`, `evidence/deploy/sepolia-verification.md`, `evidence/deploy/sepolia-onchain-check.json`, `evidence/deploy/sepolia-preflight-pass.txt`.
- **Deployer / Admin:** `0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF`
- **Блок розгортання:** `12322074` (`2026-12-12T11:40:48.029Z`)
- **Параметри:** `REWARD_TOKEN_NAME="CrowdFund Reward"`, `REWARD_TOKEN_SYMBOL="CFR"`, `REWARD_RATE=100`
- **Фактична вартість розгортання (4 транзакції):** `29,787,537,782,617 wei` (`0.000029787537782617 ETH`), залишок балансу deployer: `0.033609274128433541 ETH`.

| Контракт | Адреса (Sepolia `11155111`) | Посилання на верифікований код (Sepolia Etherscan) | Статус верифікації |
|---|---|---|---|
| `CreatorRegistry` | `0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e` | https://sepolia.etherscan.io/address/0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e#code | **Верифіковано (`solc 0.8.24`)** |
| `RewardToken` | `0x82837F6Af510246bf61a7B7480FdEc26153aca50` | https://sepolia.etherscan.io/address/0x82837F6Af510246bf61a7B7480FdEc26153aca50#code | **Верифіковано (`solc 0.8.24`)** |
| `Crowdfunding` | `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` | https://sepolia.etherscan.io/address/0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7#code | **Верифіковано (`solc 0.8.24`)** |

**Хеші транзакцій розгортання у Sepolia:**
- `CreatorRegistry` deploy (блок `12322074`): [`0xe47e7cb11e9d6ad6646482516705cd35805ffdb718b949f04e6c1aa232675de2`](https://sepolia.etherscan.io/tx/0xe47e7cb11e9d6ad6646482516705cd35805ffdb718b949f04e6c1aa232675de2)
- `RewardToken` deploy (блок `12322075`): [`0x43c8b0c87926c7dbd98fa81507dd411584a7fc4cae67267efdc47b676f5d2814`](https://sepolia.etherscan.io/tx/0x43c8b0c87926c7dbd98fa81507dd411584a7fc4cae67267efdc47b676f5d2814)
- `Crowdfunding` deploy (блок `12322076`): [`0x3e6ef22df4011f6ba1216f1e4ccbac20669b77ebfbe63933d88d698d2a2793c3`](https://sepolia.etherscan.io/tx/0x3e6ef22df4011f6ba1216f1e4ccbac20669b77ebfbe63933d88d698d2a2793c3)
- `RewardToken.grantRole(MINTER_ROLE, Crowdfunding)` (блок `12322077`): [`0xfa1c73060419a7629093636c273e0110327eab8940b1406d34ed16cba4e6afbb`](https://sepolia.etherscan.io/tx/0xfa1c73060419a7629093636c273e0110327eab8940b1406d34ed16cba4e6afbb)

---

## 12. Перелік необхідних скріншотів для звіту

| № | Скріншот (вимога методички) | Статус | Файл / Джерело |
|---|---|---|---|
| 1 | Результати запуску всіх автоматичних тестів (`npm test` — 52 passing, `npm run test:e2e:browser` — 10/10 passing) | Потрібно зняти скріншот термінала (текстові логи збережено) | Логи: `evidence/tests/test-results.txt`, `evidence/e2e/playwright-e2e-results.txt` |
| 2 | Звіт покриття коду (`npm run coverage` — 100.00% Lines / 98.81% Branches) | Потрібно зняти скріншот термінала / HTML-звіту (текстовий лог уже збережено) | Лог: `evidence/coverage/coverage-report.txt` |
| 3 | Звіт статичного аналізу Slither (`npm run slither` — 0 High/Medium + vulnerable `reentrancy-eth`) | Потрібно зняти скріншот термінала (текстові логи збережено) | Логи: `evidence/slither/slither-production.txt`, `evidence/slither/slither-vulnerable.txt` |
| 4 | Газовий звіт і таблиця оптимізацій (`npm run gas-report`, `npm run gas:benchmark`) | Потрібно зняти скріншот термінала (текстові логи збережено) | Логи: `evidence/gas/hardhat-gas-report.txt`, `evidence/gas/gas-optimization-comparison.md` |
| 5 | Каталог кампаній у вебінтерфейсі з живими даними з блокчейну (Localhost + Sepolia) та IPFS CIDv1 | **Уже збережено** | `evidence/screenshots/sepolia-ui-live.png`, `sepolia-indexer-kubo-live.png`, `ui-campaigns-live.png`, `03-campaign-created-ipfs.png`, `05-campaigns-paidout-and-failed.png` |
| 6 | Верифіковані контракти `CreatorRegistry`, `RewardToken`, `Crowdfunding` у Sepolia Etherscan (`Contract` із зеленою галочкою) | Верифікацію виконано (3/3); скріншоти вебсторінок Etherscan зняти вручну в браузері (Cloudflare блокує headless) | Посилання `#code` у розд. 11.2 та `evidence/deploy/sepolia-verification.md` |
| 7 | Попередження неправильної мережі та перемикання на цільову мережу | **Уже збережено (Playwright/локально)**; за потреби додатковий MetaMask-скріншот на Sepolia — вручну | `evidence/screenshots/01-wrong-network-banner.png` |
| 8 | Покроковий сценарій в інтерфейсі: адміністрування (реєстрація автора), створення кампанії + IPFS CID, декодована українська помилка, виплачена та провалена кампанії | **Уже збережено (Playwright/локально)**; ручний MetaMask-прогін у Sepolia (2 тестові акаунти) — за бажанням для звіту | `evidence/screenshots/02-admin-panel.png`, `03-campaign-created-ipfs.png`, `04-error-decoding-uk.png`, `05-campaigns-paidout-and-failed.png` |
| 9 | Вкладка «Історія операцій» (індексатор подій із часовими мітками, фільтрами та tx-хешами) | **Уже збережено (Playwright/локально)** | `evidence/screenshots/06-indexer-operation-history.png` |

---

## 13. Заповнена таблиця самоперевірки (22 обов'язкові вимоги + 2 додаткові)

| ID | Категорія | Вимога методички | Статус | Докази / Артефакти |
|---|---|---|---|---|
| M01 | Проєктування і контракти | Опис ролей, користувацькі сценарії (6–10), діаграма станів головного контракту | **Виконано** | `docs/architecture.md`, `docs/report-materials.md` (5 ролей, 8 сценаріїв, діаграма станів Mermaid) |
| M02 | Проєктування і контракти | Три контракти, які взаємодіють через інтерфейси; один реалізує ERC-20 | **Виконано** | `contracts/CreatorRegistry.sol`, `RewardToken.sol`, `Crowdfunding.sol`, `contracts/interfaces/*.sol` |
| M03 | Проєктування і контракти | Рольова модель щонайменше з трьома ролями | **Виконано** | `DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`, `MINTER_ROLE` + динамічна роль Вкладника |
| M04 | Проєктування і контракти | Структуровані дані (`struct` + `mapping`) і функції читання з пагінацією | **Виконано** | `Crowdfunding.getCampaigns(offset, limit)`, `CreatorRegistry.getCreators(offset, limit)` (`MAX_PAGE_SIZE = 50`) |
| M05 | Проєктування і контракти | Приймання і розподіл коштів за схемою pull payments | **Виконано** | `Crowdfunding.withdrawFunds()`, `Crowdfunding.claimRefund()`, `claimReward()` |
| M06 | Проєктування і контракти | Логіка, що спрацьовує за умовою: дедлайн і поріг суми | **Виконано** | `contribute()` (`block.timestamp < deadline`), `finalizeCampaign()` (`block.timestamp >= deadline`, `totalRaised >= goal`) |
| M07 | Проєктування і контракти | Події для всіх змін стану, власні помилки, коментарі NatSpec | **Виконано** | Усі 3 виробничі контракти та інтерфейси (0 текстових `require`, повний NatSpec) |
| M08 | Проєктування і контракти | Аварійна зупинка критичних функцій (`Pausable`) | **Виконано** | `pause()` / `unpause()` + `whenNotPaused` у `Crowdfunding`, `CreatorRegistry`, `RewardToken` |
| M09 | Безпека і тести | Вразлива версія функції, контракт-атакувальник, тест успішної атаки та тест відбитої атаки | **Виконано** | `contracts/test/VulnerableCrowdfunding.sol`, `ReentrancyAttacker.sol`, `test/ReentrancyAttack.test.ts`, `evidence/tests/test-results.txt` |
| M10 | Безпека і тести | Не менше 25 автоматичних тестів | **Виконано** | **52 пройдені unit/integration тести** + **10/10 Playwright browser E2E** (`evidence/tests/test-results.txt`, `evidence/e2e/playwright-e2e-results.txt`) |
| M11 | Безпека і тести | Покриття рядків і гілок не нижче 90 %; звіт про покриття наведено у звіті | **Виконано** | **100.00% Lines, 98.81% Branches** (`evidence/coverage/coverage-report.txt`) |
| M12 | Безпека і тести | Тести з керуванням часом локальної мережі та тести на всі випадки відмови | **Виконано** | `time.increaseTo` / `setNextBlockTimestamp` та перевірка всіх custom errors у `test/*.test.ts` |
| M13 | Безпека і тести | Звіт Slither із поясненням до кожного зауваження | **Виконано** | `evidence/slither/slither-production.{txt,json}`, `slither-vulnerable.{txt,json}`, розбір усіх 7 зауважень |
| M14 | Газ і розгортання | Звіт про газ по функціях | **Виконано** | `evidence/gas/hardhat-gas-report.txt` |
| M15 | Газ і розгортання | Щонайменше дві реальні оптимізації газу з таблицею «до і після» | **Виконано** | `scripts/gas-benchmark.ts`, `evidence/gas/gas-optimization-comparison.{md,json}` |
| M16 | Газ і розгортання | Параметризований скрипт розгортання; контракти розгорнуті локально і в Sepolia | **Виконано** | Локально (`evidence/deploy/localhost-deployment.json`) і в Sepolia (`evidence/deploy/sepolia-deployment.json`, `sepolia-onchain-check.json`, блок `12322074`) |
| M17 | Газ і розгортання | Адреси контрактів і посилання на верифікований код наведені у звіті | **Виконано** | Усі 3 контракти верифіковано в Sepolia Etherscan V2 (`evidence/deploy/sepolia-verification.{json,md}`, розд. 11.2) |
| M18 | Застосунок | Підключення MetaMask і перевірка мережі | **Виконано** | `frontend/src/main.js`, `frontend/src/config.js` (`eth_requestAccounts`, `accountsChanged`, `chainChanged`, `wallet_switchEthereumChain`) |
| M19 | Застосунок | Читання стану, надсилання транзакцій із відображенням статусу, реакція на події | **Виконано** | `frontend/src/main.js`, `frontend/index.html`, `evidence/screenshots/sepolia-ui-live.png`, `sepolia-indexer-kubo-live.png`, `ui-campaigns-live.png`, `02..05*.png` |
| M20 | Застосунок | Зрозумілі повідомлення про помилки (декодування Custom Errors) | **Виконано** | `frontend/src/errors.js` (український переклад усіх custom errors, OpenZeppelin і MetaMask помилок без hex) |
| M21 | Застосунок | Повний сценарій продемонстровано від імені двох різних акаунтів | **Виконано (локально + Playwright E2E; ручний MetaMask у Sepolia готовий)** | `scripts/demo-local.ts` (4 акаунти), `e2e/frontend.e2e.ts` (10/10 у Chrome з Kubo), `evidence/screenshots/01..06*.png`; ручний MetaMask-прогін у Sepolia — у Chrome `Profile 3` |
| M22 | Застосунок | `README.md`, `.env.example`; ключів у репозиторії немає | **Виконано** | `README.md`, `.env.example`, `.gitignore` |
| A01 | Додаткове № 1 | Метадані в IPFS, у контракті зберігається лише CID | **Виконано (живий IPFS Kubo `v0.43.1`)** | `ipfs/ipfsService.ts` (CIDv1 `bafkrei...`, реальні `kubo` + `pinata`), `evidence/ipfs/kubo-live-integration.{json,txt}`, Playwright 10/10 із `IPFS_MODE=kubo`, `evidence/screenshots/06-indexer-operation-history.png` |
| A02 | Додаткове № 2 | Мінімальний індексатор подій та історія операцій в інтерфейсі без дублікатів | **Виконано** | `indexer/eventIndexer.ts`, `indexer/server.ts`, `evidence/indexer/{health,events}-response.json`, вкладка «Історія операцій» |

---

## 14. Висновки

У ході виконання практичного заняття № 2 було розроблено та перевірено децентралізовану платформу **CrowdFund dApp** (варіант A — краудфандинг із поверненням коштів) із трьома виробничими смарт-контрактами (`CreatorRegistry`, `RewardToken`, `Crowdfunding`), підсистемою IPFS-метаданих, мінімальним індексатором подій і вебінтерфейсом на Vite + Vanilla JS + ethers.js v6.

Ключові перевірені показники:
- **Тестування:** успішно пройдено **52 із 52** модульних/інтеграційних тестів (понад удвічі вище за вимогу >= 25), **10 із 10** браузерних E2E-сценаріїв Playwright (`pageErrors = 0`, `consoleErrors = 0`, `IPFS_MODE=kubo`) та консольний E2E-прогін від 4 акаунтів (`13` проіндексованих подій, `0` дублікатів при повторній синхронізації, підтверджено у `local-e2e-summary.json` і `test/IpfsAndIndexer.test.ts`).
- **Покриття коду:** досягнуто **100.00% рядків (Lines)**, **100.00% інструкцій (Stmts)**, **100.00% функцій (Funcs)** та **98.81% гілок (Branches)** для всіх виробничих контрактів (норма методички: >= 90%).
- **Безпека:** експериментально доведено успішне викрадення **3.0 ETH** жертви через reentrancy у навчальному `VulnerableCrowdfunding` (`reentrancyCount = 3`) і повне відбиття тієї самої атаки у виробничому `Crowdfunding` завдяки CEI + `ReentrancyGuard`. Статичний аналіз **Slither 0.11.6** (102 детектори) зафіксував **0 High**, **0 Medium** та **0 Reentrancy** у виробничих контрактах (усі 7 зауважень `Low`/`Informational` обґрунтовано).
- **Оптимізація газу:** комбінація пакування структури `Campaign` (із 6 до 2 фіксованих слотів) та кешування/`calldata`/`unchecked` зменшила витрати газу на **−41.69%** для першого внеску `contribute` (з `100,028` до `58,325` gas), на **−37.74%** для `finalizeCampaign` (з `57,270` до `35,659` gas), на **−31.75%** для пагінованого читання `getCampaigns(0, 5)` (з `132,657` до `90,534` gas) та на **−14.41% / −15.75%** для `createCampaign` (до `171,027` / `153,927` gas).
- **Публічне розгортання та верифікація:** усі три виробничі контракти розгорнуто в **Ethereum Sepolia (`chainId = 11155111`, блок `12322074`)** за `0.000029787537782617 ETH` (`29,787,537,782,617 wei`) і **успішно верифіковано на Sepolia Etherscan V2** (`evidence/deploy/sepolia-verification.md`), індексатор та фронтенд перевірено у зв'язці з Sepolia та живим IPFS Kubo `v0.43.1`.

---

## 15. Розгорнуті відповіді на 8 питань до захисту

Нижче наведено відповіді на всі 8 питань з розділу **«Питання до захисту»** оригінальної методички з точною прив'язкою до коду **CrowdFund dApp**.

### Питання 1. Чому виплати зроблено так, що отримувач забирає їх сам, а не отримує розсилкою?
У **CrowdFund dApp** застосовано патерн **Pull Payments** (`withdrawFunds` у `Crowdfunding.sol:210-228`, `claimRefund` у `Crowdfunding.sol:231-248`, `claimReward` у `Crowdfunding.sol:251-271`) замість масової розсилки (Push Payments) з трьох критичних причин:
1. **Захист від DoS через перевищення ліміту газу блоку (Block Gas Limit DoS):** якби `finalizeCampaign` у циклі повертала ETH усім вкладникам проваленої кампанії, то за великої кількості учасників транзакція перевищила б ліміт газу блоку, і кошти назавжди залишилися б заблокованими в контракті.
2. **Захист від DoS зловмисним отримувачем:** якщо хоча б один вкладник є смарт-контрактом, чий `receive()` навмисно викликає `revert()` (як у нашому тесті `EthTransferFailed` у `test/Crowdfunding.test.ts`), один збій у циклі Push-розсилки заблокував би повернення коштів усім іншим чесним вкладникам. За схемою Pull кожен вкладник ізольований у власній транзакції.
3. **Справедливий розподіл витрат на газ і безпека:** газ за отримання повернення чи винагороди сплачує сам отримувач, а окрема транзакція на одну адресу спрощує дотримання CEI та `nonReentrant`.

### Питання 2. Покажіть у своєму коді порядок «перевірки, зміна стану, зовнішній виклик». Що станеться, якщо поміняти місцями два останні кроки?
Порядок **Checks-Effects-Interactions (CEI)** чітко реалізований у трьох функціях `contracts/Crowdfunding.sol`:
- **`claimRefund` (рядки 231–248):**
  - *Checks* (рядки 232–241): перевірка існування кампанії, стану `CampaignState.Failed` та `contributed > 0`;
  - *Effects* (рядки 243–244): `_contributions[campaignId][msg.sender] = 0;` та `emit RefundClaimed(...)`;
  - *Interactions* (рядки 246–247): `(bool success, ) = payable(msg.sender).call{value: contributed}("");`.
- **`withdrawFunds` (рядки 210–228):** спочатку `campaign.state = CampaignState.PaidOut;` (рядок 223), і лише потім `.call{value: amount}("")` (рядок 226).
- **`claimReward` (рядки 251–271):** спочатку `_rewardClaimed[campaignId][msg.sender] = true;` (рядок 267), і лише потім `rewardToken.mint(...)` (рядок 270).

**Що станеться, якщо поміняти місцями Effects і Interactions:** виникає класична вразливість **Reentrancy**, що прямо продемонстровано в `contracts/test/VulnerableCrowdfunding.sol` (рядки 109–113): зовнішній `.call` передає керування у функцію `receive()` контракту-отримувача (`ReentrancyAttacker.sol:60-67`) у момент, коли `_contributions[campaignId][msg.sender]` ще не обнулено. Атакувальник рекурсивно викликає `claimRefund` знову і знову, виводячи чужі ETH з контракту, доки баланс не впаде до нуля (у нашому тесті з вразливого контракту викрадено `3.0 ETH` жертви за `reentrancyCount = 3`).

### Питання 3. Чим `call` відрізняється від `transfer` і чому `transfer` більше не радять використовувати?
- **`transfer(amount)`** (і `send(amount)`) жорстко обмежує кількість газу, що передається отримувачу, значенням **2300 gas**. Цього вистачає лише на базову емісію події, але замало для запису в storage або проксі-викликів. Крім того, `transfer` автоматично робить `revert` при збої.
- **`call{value: amount}("")`** передає доступний газ (згідно з правилом EIP-150 — до 63/64 залишку газу) і повертає кортеж `(bool success, bytes memory data)`, який контракт зобов'язаний перевірити (`if (!success) revert EthTransferFailed(...)` у `Crowdfunding.sol:226-227` і `246-247`).
- **Чому `transfer` більше не рекомендують:** після хардфорку Istanbul (**EIP-1884**) вартість інструкції `SLOAD` зросла, а сучасні гаманці дедалі частіше є **смарт-контрактами** (Safe/Gnosis Safe, Account Abstraction ERC-4337, проксі-контракти), чий `receive()` потребує більше 2300 gas. Використання `transfer` ламає сумісність із такими гаманцями і може назавжди заблокувати їхні виплати. Тому сучасний стандарт безпеки — `.call{value: ...}("")` **у зв'язці з CEI та `ReentrancyGuard`**.

### Питання 4. Яка функція у вас найдорожча за газом і чому? Що саме дала кожна оптимізація?
Серед операцій (без урахування одноразового деплою контрактів) найдорожчими є:
- **`CreatorRegistry.registerCreator`** — в середньому **229,778 gas** (`218,300–235,532` gas), оскільки вона одночасно ініціалізує кілька нових «холодних» слотів storage (20,000 gas за слот): записує структуру `CreatorProfile` (включно з двома динамічними рядками `name` і `metadataCid`), додає адресу до масиву `_creatorList.push` і видає роль `CREATOR_ROLE` у мапінгу `AccessControl`.
- У головному контракті `Crowdfunding` найдорожчою функцією є **`createCampaign`** — в середньому **164,095 gas** (`153,927–171,027` gas), оскільки вона виконує зовнішній `STATICCALL` до `CreatorRegistry.isActiveCreator`, записує нові слоти структури `Campaign` і зберігає динамічний рядок `metadataCid` (59-символьний CIDv1 займає 3 слоти: довжина + 2 слоти даних).

**Що дала кожна з двох оптимізацій (`evidence/gas/gas-optimization-comparison.md`):**
1. **Оптимізація № 1 (Storage Struct Packing — з 6 до 2 фіксованих слотів):** дала основну економію за рахунок скорочення дорогих операцій `SSTORE`/`SLOAD`: `contribute` (1-й внесок) подешевшав на **−40,294 gas (−40.28%)**, `finalizeCampaign` — на **−21,141 gas (−36.91%)**, `getCampaigns(0, 5)` — на **−41,663 gas (−31.41%)**, `createCampaign` — на **−28,513 gas (−14.27% / −15.61%)**. Водночас розмір байткоду деплою зріс на `+109,440 gas` через додаткові інструкції бітового пакування/маскування.
2. **Оптимізація № 2 (кешування storage-полів, `string calldata`, безпечний `unchecked`):** додатково зменшила виконання (`contribute` ще на −1,409 / −1,069 gas, `finalizeCampaign` ще на −470 gas, `claimReward` на −428 gas) та повністю компенсувала витрати на деплой — зменшивши його на **−127,194 gas (−6.52%)** порівняно з Опт. 1, забезпечивши підсумкову економію навіть на розгортанні (**−17,754 gas** проти Baseline).

### Питання 5. Чому не можна покладатися на `block.timestamp` з точністю до секунд?
У блокчейні Ethereum мітку часу `block.timestamp` встановлює валідатор (пропозер) поточного слота. У мережі PoS слоти мають фіксований крок **12 секунд**, але навіть із правилами консенсусу валідатор може незначно впливати на час включення транзакції (затримка на 1–2 слоти або порядок транзакцій у межах блоку).
- Тому `block.timestamp` **не можна** використовувати як джерело випадковості (RNG) або для критичних аукціонів/ігор із секундною точністю.
- У **CrowdFund dApp** `block.timestamp` використовується виключно для перевірки дедлайнів кампаній (`Crowdfunding.sol:138, 171, 199`), тривалість яких у реальному сценарії становить години або дні. За таких масштабів похибка ~12 секунд не створює вразливості (що також задокументовано в розборі Slither, пп. 1–3).

### Питання 6. Що побачить користувач в інтерфейсі, якщо контракт відхилить його транзакцію?
Користувач **ніколи не побачить сирого hex-дампу або незрозумілого JSON-RPC стектрейсу**. У модулі `frontend/src/errors.js` реалізовано багаторівневе декодування (`decodeError`):
1. Спочатку перехоплюються помилки гаманця MetaMask (наприклад, код `4001` -> *«Транзакцію скасовано користувачем у MetaMask.»*, `INSUFFICIENT_FUNDS` -> *«Недостатньо ETH на балансі акаунта для суми переказу та сплати комісії (gas).»*).
2. Для відмов EVM рекурсивно витягуються hex-дані (`extractRevertData`) і декодуються через ABI усіх трьох розгорнутих контрактів + резервний `FALLBACK_INTERFACES`.
3. Кожна власна помилка Solidity та OpenZeppelin перекладається зрозумілою українською мовою і відображається в червоному статусному банері (`#txBanner`), наприклад:
   - `CampaignStillActive` -> *«Кампанія ще триває: фіналізація можлива лише після настання дедлайну.»*
   - `AccessControlUnauthorizedAccount` -> *«Недостатньо прав доступу для акаунта 0x.... Потрібна роль: Адміністратор (DEFAULT_ADMIN_ROLE).»*
   - `EnforcedPause` -> *«Контракт перебуває у режимі аварійної паузи. Дію тимчасово заблоковано адміністратором.»*
   - `RewardAlreadyClaimed` -> *«Винагороду CFR за цією кампанією вже було отримано раніше.»*

### Питання 7. Чи справді дані у змінній, оголошеній як `private`, ніхто не може прочитати?
**Ні, це поширена помилка.** Модифікатор `private` у Solidity (наприклад, `mapping(uint256 => Campaign) private _campaigns` у `Crowdfunding.sol:43` або `mapping(address => CreatorProfile) private _creators` у `CreatorRegistry.sol:20`) обмежує доступ **лише на рівні інших смарт-контрактів** усередині EVM (не генерує автоматичний публічний getter і забороняє пряме звернення з похідних/сторонніх контрактів).
- Уся пам'ять блокчейну Ethereum є **повністю публічною**. Будь-хто може прочитати будь-який слот storage напряму через JSON-RPC метод **`eth_getStorageAt(contractAddress, slot)`**, обчисливши індекс слота мапінгу через `keccak256(abi.encode(key, baseSlot))`, або проаналізувавши вхідні дані (`calldata`) транзакцій в історії блоків.
- Тому у блокчейні **ніколи не можна зберігати секрети** (паролі, приватні ключі, персональні дані у відкритому вигляді) навіть у `private`-змінних. У **CrowdFund dApp** `private` застосовано виключно для інкапсуляції та чистого API (щоб зовнішні виклики проходили через `getCampaign`/`getCampaigns` з валідацією), і жодних секретів у контрактах немає.

### Питання 8. Що довелося б змінити, якби систему розгортали в основній мережі (Ethereum Mainnet)?
Для безпечного виходу в **Ethereum Mainnet** із реальними коштами знадобився б комплекс організаційних та технічних змін:
1. **Управління ключами та адмініструванням:** замінити одиночний EOA-гаманець адміністратора на **мультипідписний гаманець (Safe / Gnosis Safe, напр. 3-з-5)** для `DEFAULT_ADMIN_ROLE` та додати **TimelockController** для затримки критичних адміністративних змін (окрім екстреного `PAUSER_ROLE`, який має спрацьовувати миттєво).
2. **Незалежний аудит безпеки та формальна верифікація:** провести зовнішній аудит смарт-контрактів, додати fuzzing та інваріантне тестування (Foundry / Echidna), а також програму Bug Bounty (наприклад, Immunefi).
3. **Захист економіки та обмеження ризиків:** додати мінімальну та максимальну тривалість кампанії (`minDuration`, `maxDuration`), обмеження максимальної емісії (`cap`) або механіку спалювання для `RewardToken`, а також можливу комісію протоколу та екстрений механізм виведення лише в разі довготривалої паузи (щоб пауза не могла назавжди заблокувати повернення коштів вкладників — наприклад, дозволити `claimRefund` навіть під час паузи або обмежити строк паузи).
4. **Оптимізація витрат для користувачів (L2):** через високу вартість газу в L1 Mainnet доцільно розгортати таку платформу в Ethereum L2 (Arbitrum, Optimism, Base), що зменшить комісію за `createCampaign` і `contribute` на порядки.
5. **Виробнича інфраструктура off-chain:** замінити локальний JSON-чекпоінт індексатора на відмовостійку БД (PostgreSQL) або **The Graph**, додати обробку реорганізацій блоків (**chain reorgs** з буфером підтверджень 12–64 блоки), резервні RPC-провайдери, моніторинг подій та алертинг (OpenZeppelin Defender / Tenderly), а для IPFS — дублювання пінінгу у кількох провайдерів (Pinata + Filebase/власний кластер Kubo).
