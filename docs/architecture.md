# Архітектура проєкту CrowdFund dApp

## 1. Загальний огляд системи
**CrowdFund dApp** реалізує варіант **A — «Краудфандинг із поверненням коштів»**. Система складається з трьох виробничих смарт-контрактів, які взаємодіють виключно через інтерфейси (`ICreatorRegistry`, `IRewardToken`, `ICrowdfunding`), а також двох додаткових модулів: зберігання метаданих у **IPFS** (у блокчейні фіксується лише CID) та мінімального **індексатора подій** для історії операцій у вебінтерфейсі.

```mermaid
flowchart LR
    UI["Web UI (Vite + Vanilla JS + MetaMask)"]
    IDX["Event Indexer & IPFS Gateway (Node.js)"]
    IPFS["IPFS Storage (CIDv1: Local / Kubo / Pinata)"]
    CF["Crowdfunding.sol"]
    CR["CreatorRegistry.sol"]
    RT["RewardToken.sol (ERC-20 CFR)"]

    UI -->|"MetaMask TX / RPC Reads"| CF
    UI -->|"MetaMask TX / RPC Reads"| CR
    UI -->|"Read CFR Balance"| RT
    UI -->|"POST /api/ipfs & GET /ipfs/:cid"| IDX
    UI -->|"GET /api/events"| IDX
    IDX -->|"Pin / Fetch by CIDv1"| IPFS
    IDX -->|"provider.getLogs + Live Polling"| CF
    IDX -->|"provider.getLogs + Live Polling"| CR
    IDX -->|"provider.getLogs + Live Polling"| RT
    CF -->|"ICreatorRegistry.isActiveCreator()"| CR
    CF -->|"IRewardToken.mint()"| RT
```

---

## 2. Рольова модель та механізм перевірки повноважень

Система реалізує рольову модель на базі `OpenZeppelin AccessControl` у поєднанні з доменною роллю вкладника (усього 3 бізнес-ролі + 2 спеціалізовані технічні ролі):

| Роль | Технічний механізм | Як призначається | Дозволені дії | Перевірка повноважень |
|---|---|---|---|---|
| **Адміністратор (Admin)** | `DEFAULT_ADMIN_ROLE` у `CreatorRegistry`, `RewardToken`, `Crowdfunding` | Призначається адресі `admin` у конструкторах контрактів при розгортанні | Реєстрація/деактивація авторів, призначення ролей (`PAUSER_ROLE`, `MINTER_ROLE`), аварійна зупинка `RewardToken` (`pause`/`unpause` у `Crowdfunding` та `CreatorRegistry` виконується через `PAUSER_ROLE`, надану адміністратору) | Модифікатор `onlyRole(DEFAULT_ADMIN_ROLE)` |
| **Автор кампанії (Creator)** | `CREATOR_ROLE` + `CreatorProfile.active == true` у `CreatorRegistry` | Призначається адміністратором через `CreatorRegistry.registerCreator(creator, name, metadataCid)` | Створення кампаній у `Crowdfunding`, оновлення власного CID профілю, виведення зібраних коштів (`withdrawFunds`) власної успішної кампанії | `creatorRegistry.isActiveCreator(msg.sender)` при створенні; `msg.sender == campaign.creator` при виведенні |
| **Вкладник (Backer)** | Динамічна доменна роль на основі ончейн-внеску `contributions[campaignId][account] > 0` | Набувається будь-яким зовнішнім акаунтом автоматично після виклику `contribute(campaignId)` | Внесення ETH до активної кампанії, фіналізація кампанії після дедлайну, повернення власного внеску (`claimRefund`) у проваленій кампанії, отримання ERC-20 винагороди (`claimReward`) в успішній кампанії | Перевірка `contributions[campaignId][msg.sender] > 0` та `!rewardClaimed[campaignId][msg.sender]` |
| **Оператор паузи (Pauser)** | `PAUSER_ROLE` у `Crowdfunding` та `CreatorRegistry` | Надається адміністратору при розгортанні, може бути делегована окремій адресі | Аварійна зупинка (`pause`) та відновлення (`unpause`) критичних функцій | Модифікатор `onlyRole(PAUSER_ROLE)` |
| **Емітент винагород (Minter)** | `MINTER_ROLE` у `RewardToken` | Надається адміністратором виключно адресі контракту `Crowdfunding` після розгортання | Карбування (`mint`) токенів `CFR` вкладникам успішних кампаній | Модифікатор `onlyRole(MINTER_ROLE)` |

---

## 3. Користувацькі сценарії (8 сценаріїв)

1. **Реєстрація автора кампанії (Admin):** Адміністратор реєструє нового автора в `CreatorRegistry`, вказуючи ім'я та CID профілю; автор отримує роль `CREATOR_ROLE` і статус `active = true`.
2. **Створення кампанії з метаданими в IPFS (Creator):** Авторизований автор завантажує опис кампанії (назва, опис, категорія) в IPFS, отримує `CIDv1` і викликає `Crowdfunding.createCampaign(goal, deadline, metadataCid)`. У блокчейні зберігається лише `metadataCid`, а кампанія переходить у стан `Active`.
3. **Фінансування кампанії вкладниками (Backer):** Один або кілька вкладників надсилають ETH через `Crowdfunding.contribute(campaignId)` до настання дедлайну. Їхні внески обліковуються у `contributions[campaignId][backer]`, збільшується `totalRaised`.
4. **Фіналізація успішної кампанії після дедлайну (Будь-який учасник):** Після настання `block.timestamp >= deadline` будь-який учасник викликає `finalizeCampaign(campaignId)`. Оскільки `totalRaised >= goal`, кампанія переходить у стан `Successful`.
5. **Самостійне виведення зібраних коштів автором (Creator — Pull Payment):** Автор успішної кампанії викликає `withdrawFunds(campaignId)`. Контракт спершу змінює стан на `PaidOut` (CEI), після чого переказує `totalRaised` ETH автору через `call`. Повторне виведення неможливе.
6. **Отримання ERC-20 винагороди вкладником (Backer):** Вкладник успішної кампанії (у стані `Successful` або `PaidOut`) викликає `claimReward(campaignId)`. Контракт фіксує `rewardClaimed[campaignId][msg.sender] = true` і карбує `contribution * rewardRate` токенів `CFR` через `IRewardToken.mint(...)`.
7. **Провал кампанії та повернення коштів (Backer — Pull Payment):** Якщо після дедлайну `totalRaised < goal`, виклик `finalizeCampaign(campaignId)` переводить кампанію у стан `Failed`. Кожен вкладник самостійно викликає `claimRefund(campaignId)`: контракт спершу обнуляє `contributions[campaignId][msg.sender] = 0`, а потім повертає ETH через `call`.
8. **Аварійна зупинка та блокування неавторизованих дій (Admin / Security):** У разі інциденту адміністратор викликає `pause()`, блокуючи створення кампаній, внески, виплати, повернення та винагороди до виклику `unpause()`. Деактивація автора (`setCreatorStatus(creator, false)`) забороняє йому створювати нові кампанії, не блокуючи повернення/виплати за вже існуючими.

---

## 4. Діаграма станів головного контракту (`Crowdfunding`)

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

**Інваріанти переходів:**
- Усі переходи є монотонними та незворотними (`Active -> Successful -> PaidOut` або `Active -> Failed`).
- Неможливо повернутися у стан `Active`, фіналізувати кампанію двічі, вивести кошти двічі, отримати повернення двічі або отримати винагороду двічі.
- Баланс контракту `Crowdfunding` завжди дорівнює сумі невиведених коштів активних/успішних кампаній плюс неповернутих внесків провалених кампаній.

---

## 5. Специфікація публічних функцій, подій та власних помилок

### 5.1. `CreatorRegistry.sol`
| Функція | Хто може викликати | Зміна стану | Події | Власні помилки |
|---|---|---|---|---|
| `registerCreator(address creator, string calldata name, string calldata metadataCid)` | `DEFAULT_ADMIN_ROLE` (не на паузі) | Додає `CreatorProfile`, додає адресу до масиву, видає `CREATOR_ROLE` | `CreatorRegistered`, `RoleGranted` | `ZeroAddress`, `EmptyName`, `EmptyMetadataCid`, `CreatorAlreadyRegistered` |
| `setCreatorStatus(address creator, bool active)` | `DEFAULT_ADMIN_ROLE` (не на паузі) | Оновлює `creators[creator].active`, видає/відкликає `CREATOR_ROLE` | `CreatorStatusUpdated` | `CreatorNotFound` |
| `updateCreatorMetadata(string calldata metadataCid)` | Активний автор (`CREATOR_ROLE`, не на паузі) | Оновлює `creators[msg.sender].metadataCid` | `CreatorMetadataUpdated` | `CreatorNotFound`, `EmptyMetadataCid`, `CreatorInactive` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає стан `Pausable` | `Paused` / `Unpaused` | (OpenZeppelin `AccessControlUnauthorizedAccount`) |
| `isActiveCreator(address account)` | Будь-хто (`view`) | — | — | — |
| `getCreator(address creator)` | Будь-хто (`view`) | — | — | `CreatorNotFound` |
| `getCreators(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |

### 5.2. `RewardToken.sol`
| Функція | Хто може викликати | Зміна стану | Події | Власні помилки |
|---|---|---|---|---|
| `mint(address to, uint256 amount)` | `MINTER_ROLE` (не на паузі) | Карбує `amount` токенів `CFR` на адресу `to` | `Transfer`, `RewardsMinted` | `ZeroAddress`, `ZeroAmount` |
| `pause()` / `unpause()` | `DEFAULT_ADMIN_ROLE` | Блокує/розблоковує `_update` (мінт і перекази) | `Paused` / `Unpaused` | (OpenZeppelin `AccessControlUnauthorizedAccount`, `EnforcedPause`) |

### 5.3. `Crowdfunding.sol`
| Функція | Хто може викликати | Зміна стану | Події | Власні помилки |
|---|---|---|---|---|
| `createCampaign(uint96 goal, uint64 deadline, string calldata metadataCid)` | Активний автор (перевірка через `ICreatorRegistry`, не на паузі) | Створює запис у `campaigns[id]`, інкрементує `campaignCount` | `CampaignCreated` | `NotActiveCreator`, `InvalidGoal`, `InvalidDeadline`, `EmptyMetadataCid` |
| `contribute(uint256 campaignId)` (`payable`) | Будь-який користувач (не на паузі) | Збільшує `contributions[id][msg.sender]`, `c.totalRaised`, за потреби `c.contributorCount` | `ContributionReceived` | `CampaignNotFound`, `InvalidCampaignState`, `CampaignDeadlinePassed`, `ZeroContribution`, `AmountExceedsLimit` |
| `finalizeCampaign(uint256 campaignId)` | Будь-який користувач (не на паузі) | Змінює `c.state` на `Successful` або `Failed` | `CampaignFinalized` | `CampaignNotFound`, `InvalidCampaignState`, `CampaignStillActive` |
| `withdrawFunds(uint256 campaignId)` | Лише `c.creator` (не на паузі, `nonReentrant`) | Спочатку `c.state = PaidOut`, потім переказ ETH через `call` | `FundsWithdrawn` | `CampaignNotFound`, `NotCampaignCreator`, `InvalidCampaignState`, `EthTransferFailed` |
| `claimRefund(uint256 campaignId)` | Вкладник із внеском > 0 (не на паузі, `nonReentrant`) | Спочатку `contributions[id][msg.sender] = 0`, потім переказ ETH через `call` | `RefundClaimed` | `CampaignNotFound`, `InvalidCampaignState`, `NothingToRefund`, `EthTransferFailed` |
| `claimReward(uint256 campaignId)` | Вкладник успішної кампанії (не на паузі, `nonReentrant`) | Спочатку `rewardClaimed[id][msg.sender] = true`, потім `rewardToken.mint(...)` | `RewardClaimed` | `CampaignNotFound`, `InvalidCampaignState`, `NoContribution`, `RewardAlreadyClaimed` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає стан аварійної паузи | `Paused` / `Unpaused` | (OpenZeppelin `AccessControlUnauthorizedAccount`) |
| `getCampaign(uint256 campaignId)` | Будь-хто (`view`) | — | — | `CampaignNotFound` |
| `getCampaigns(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |

---

## 6. Додаткові завдання
### 6.1. IPFS-метадані кампаній
- Формат JSON-метаданих кампанії: `{ schemaVersion, title, description, category, createdAt }`.
- Обчислення ідентифікатора відбувається за специфікацією **IPFS CIDv1** (`version = 0x01`, `codec = 0x55 (raw)`, `multihash = 0x12 0x20 <sha256>`, `multibase = 'b' + base32lower`), що дає `bafkrei...`, ідентичний `ipfs add --cid-version=1 --raw-leaves`.
- Підтримуються три режими: `local` (контентно-адресоване файлове сховище `.ipfs-store/` із локальним HTTP-шлюзом `/ipfs/:cid`), `kubo` (локальний демон IPFS) та `pinata` (публічна мережа IPFS через Pinata JWT).
- У смарт-контракті `Crowdfunding.sol` зберігається виключно рядок `metadataCid`.

### 6.2. Мінімальний індексатор подій
- Легковагий сервіс на Node.js + ethers.js v6 без надлишкової СУБД (in-memory індекс + JSON-чекпоінт `.indexer-state.json`).
- Підтримує історичний backfill (`provider.getLogs` чанками по 2000 блоків) та регулярне опитування нових блоків.
- Гарантує відсутність дублікатів завдяки ключу дедуплікації `${transactionHash}:${logIndex}`.
- Надає HTTP API `GET /api/events` (з фільтрами `campaignId`, `eventName`, `actor`, `limit`), яке відображається в панелі «Історія операцій» у вебінтерфейсі.
