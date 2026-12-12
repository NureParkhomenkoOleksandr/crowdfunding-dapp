# Розділ 2. Смарт-контракти, інтерфейси та ключові фрагменти вихідного коду — CrowdFund dApp

Усі три виробничі смарт-контракти написані на **Solidity `0.8.24`** із використанням стандартних аудитованих базових контрактів **OpenZeppelin Contracts `5.6.1`**, повними коментарями **NatSpec**, власними помилками (**Custom Errors**, `0` текстових рядків у `require`) та строгою міжконтрактною взаємодією через інтерфейси в `contracts/interfaces/`.

---

## 2.1. Огляд трьох виробничих контрактів та інтерфейсів

### 1. Інтерфейси (`contracts/interfaces/`)
- **`contracts/interfaces/ICreatorRegistry.sol`** (62 рядки): визначає структуру `CreatorProfile` (`account`, `name`, `metadataCid`, `active`, `registeredAt`), 3 події (`CreatorRegistered`, `CreatorStatusUpdated`, `CreatorMetadataUpdated`) і 7 зовнішніх функцій реєстру авторів.
- **`contracts/interfaces/IRewardToken.sol`** (16 рядків): наслідує стандартний `IERC20` від OpenZeppelin, додає подію `RewardsMinted(address indexed to, uint256 amount)` та інтерфейсну функцію `mint(address to, uint256 amount)`.
- **`contracts/interfaces/ICrowdfunding.sol`** (112 рядків): визначає перелік станів `enum CampaignState { Active, Successful, Failed, PaidOut }`, read-only проєкцію `struct CampaignView`, 6 доменних подій та 11 зовнішніх функцій головного контракту.

### 2. `contracts/CreatorRegistry.sol` (157 рядків)
- **Наслідування:** `AccessControl`, `Pausable`, `ICreatorRegistry`.
- **Ролі:** `DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE = keccak256("CREATOR_ROLE")`, `PAUSER_ROLE = keccak256("PAUSER_ROLE")`.
- **Дані:** `mapping(address => CreatorProfile) private _creators` та `address[] private _creatorList` для детермінованої пагінації `getCreators(offset, limit)` із жорстким обмеженням `MAX_PAGE_SIZE = 50`.
- **Призначення:** веде реєстр авторизованих авторів, їхній статус активності та CID профілю в IPFS; контракт `Crowdfunding` викликає виключно `creatorRegistry.isActiveCreator(msg.sender)` через інтерфейс `ICreatorRegistry`.

### 3. `contracts/RewardToken.sol` (53 рядки)
- **Наслідування:** `ERC20`, `AccessControl`, `Pausable`, `IRewardToken`.
- **Ролі:** `DEFAULT_ADMIN_ROLE` (отримує `admin` у конструкторі, керує ролями та `pause()`/`unpause()`), `MINTER_ROLE = keccak256("MINTER_ROLE")` (надається під час розгортання виключно контракту `Crowdfunding`).
- **Параметри:** назва `CrowdFund Reward`, символ `CFR`, 18 десяткових знаків.
- **Особливість безпеки:** перевизначений внутрішній хук `_update(address from, address to, uint256 value) internal override whenNotPaused` (рядки 50–52) централізовано блокує як карбування (`mint`), так і звичайні перекази (`transfer`/`transferFrom`) у режимі аварійної паузи.

### 4. `contracts/Crowdfunding.sol` (346 рядків)
- **Наслідування:** `AccessControl`, `Pausable`, `ReentrancyGuard`, `ICrowdfunding`.
- **Ролі та незмінні залежності:** `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE = keccak256("PAUSER_ROLE")`, `MAX_PAGE_SIZE = 50`, `ICreatorRegistry public immutable creatorRegistry`, `IRewardToken public immutable rewardToken`, `uint256 public immutable rewardRate`.
- **Дані:**
  - `mapping(uint256 => Campaign) private _campaigns` (упакована структура: 2 фіксовані 32-байтові слоти + динамічний `string metadataCid`);
  - `mapping(uint256 => mapping(address => uint96)) private _contributions`;
  - `mapping(uint256 => mapping(address => bool)) private _rewardClaimed`;
  - `uint256 private _campaignCount`.
- **Безпека:** відсутні `receive()` і `fallback()`, усі фінансові функції реалізують **Pull Payments + Checks-Effects-Interactions (CEI) + `nonReentrant` + `whenNotPaused`**.

---

## 2.2. Повна таблиця публічних функцій виробничих контрактів

### Таблиця 2.1. Публічні функції `CreatorRegistry.sol`

| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `registerCreator(address creator, string calldata name, string calldata metadataCid)` | `DEFAULT_ADMIN_ROLE` (`whenNotPaused`) | Записує `_creators[creator]`, додає адресу у `_creatorList`, видає `CREATOR_ROLE` | `CreatorRegistered`, `RoleGranted` | `ZeroAddress`, `EmptyName`, `EmptyMetadataCid`, `CreatorAlreadyRegistered`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `setCreatorStatus(address creator, bool active)` | `DEFAULT_ADMIN_ROLE` (`whenNotPaused`) | Оновлює `_creators[creator].active`, надає або відкликає `CREATOR_ROLE` | `CreatorStatusUpdated`, `RoleGranted`/`RoleRevoked` | `CreatorNotFound`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `updateCreatorMetadata(string calldata metadataCid)` | Активний автор (`CREATOR_ROLE` + `active`, `whenNotPaused`) | Оновлює `_creators[msg.sender].metadataCid` | `CreatorMetadataUpdated` | `CreatorNotFound`, `CreatorInactive`, `EmptyMetadataCid`, `EnforcedPause` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає стан `Pausable` | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause` / `ExpectedPause` |
| `isActiveCreator(address account)` | Будь-хто (`view`) | — | — | — |
| `getCreator(address creator)` | Будь-хто (`view`) | — | — | `CreatorNotFound` |
| `getCreators(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |
| `creatorCount()` | Будь-хто (`view`) | — | — | — |

### Таблиця 2.2. Публічні функції `RewardToken.sol`

| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `mint(address to, uint256 amount)` | `MINTER_ROLE` (`whenNotPaused`) | Збільшує `balanceOf[to]` і `totalSupply` на `amount` | `Transfer`, `RewardsMinted` | `ZeroAddress`, `ZeroAmount`, `EnforcedPause`, `AccessControlUnauthorizedAccount` |
| `pause()` / `unpause()` | `DEFAULT_ADMIN_ROLE` | Перемикає стан `Pausable` (блокує `_update`: мінт і перекази) | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause` / `ExpectedPause` |
| Стандартні ERC-20 (`transfer`, `approve`, `transferFrom`, `balanceOf`, `totalSupply`, `allowance`, `name`, `symbol`, `decimals`) | Будь-хто (зміни стану блокуються при `paused`) | Баланси та ліміти дозволів ERC-20 | `Transfer`, `Approval` | `ERC20InsufficientBalance`, `ERC20InsufficientAllowance`, `ERC20InvalidReceiver`, `EnforcedPause` |

### Таблиця 2.3. Публічні функції `Crowdfunding.sol`

| Функція | Хто може викликати | Що змінює у стані | Події | Власні помилки |
|---|---|---|---|---|
| `createCampaign(uint96 goal, uint64 deadline, string calldata metadataCid)` | Активний автор (`creatorRegistry.isActiveCreator(msg.sender)`, `whenNotPaused`) | Інкрементує `_campaignCount`, записує `_campaigns[campaignId]` у стані `Active` | `CampaignCreated` | `NotActiveCreator`, `InvalidGoal`, `InvalidDeadline`, `EmptyMetadataCid`, `EnforcedPause` |
| `contribute(uint256 campaignId)` (`payable`) | Будь-який користувач (`whenNotPaused`) | Збільшує `_contributions[id][msg.sender]`, `campaign.totalRaised` і (для першого внеску) `campaign.contributorCount` | `ContributionReceived` | `CampaignNotFound`, `ZeroContribution`, `AmountExceedsLimit`, `InvalidCampaignState`, `CampaignDeadlinePassed`, `EnforcedPause` |
| `finalizeCampaign(uint256 campaignId)` | Будь-який користувач (`whenNotPaused`) | Переводить `campaign.state` з `Active` у `Successful` (`totalRaised >= goal`) або `Failed` | `CampaignFinalized` | `CampaignNotFound`, `InvalidCampaignState`, `CampaignStillActive`, `EnforcedPause` |
| `withdrawFunds(uint256 campaignId)` | Лише `campaign.creator` (`whenNotPaused`, `nonReentrant`) | Змінює `campaign.state = PaidOut`, переказує `totalRaised` ETH автору через `.call` | `FundsWithdrawn` | `CampaignNotFound`, `NotCampaignCreator`, `InvalidCampaignState`, `EthTransferFailed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `claimRefund(uint256 campaignId)` | Вкладник проваленої кампанії (`whenNotPaused`, `nonReentrant`) | Обнуляє `_contributions[id][msg.sender] = 0`, повертає ETH вкладнику через `.call` | `RefundClaimed` | `CampaignNotFound`, `InvalidCampaignState`, `NothingToRefund`, `EthTransferFailed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `claimReward(uint256 campaignId)` | Вкладник успішної/виплаченої кампанії (`whenNotPaused`, `nonReentrant`) | Фіксує `_rewardClaimed[id][msg.sender] = true`, викликає `rewardToken.mint(...)` | `RewardClaimed`, `Transfer`, `RewardsMinted` | `CampaignNotFound`, `InvalidCampaignState`, `NoContribution`, `RewardAlreadyClaimed`, `ReentrancyGuardReentrantCall`, `EnforcedPause` |
| `pause()` / `unpause()` | `PAUSER_ROLE` | Перемикає стан аварійної зупинки | `Paused` / `Unpaused` | `AccessControlUnauthorizedAccount`, `EnforcedPause` / `ExpectedPause` |
| `getCampaign(uint256 campaignId)` | Будь-хто (`view`) | — | — | `CampaignNotFound` |
| `getCampaigns(uint256 offset, uint256 limit)` | Будь-хто (`view`) | — (пагінація `1..50`) | — | `InvalidPaginationLimit` |
| `getContribution(uint256 campaignId, address backer)` | Будь-хто (`view`) | — | — | — |
| `hasClaimedReward(uint256 campaignId, address backer)` | Будь-хто (`view`) | — | — | — |
| `campaignCount()` | Будь-хто (`view`) | — | — | — |

---

## 2.3. Ключові фрагменти вихідного коду з поясненнями

### 1. Пакування структури `struct Campaign` (`contracts/Crowdfunding.sol`, рядки 30–46)

```solidity
    /// @notice Storage-packed campaign record (2 fixed slots + dynamic IPFS CID string).
    struct Campaign {
        // Slot 0: 20 + 8 + 1 = 29 bytes
        address creator;
        uint64 deadline;
        CampaignState state;
        // Slot 1: 12 + 12 + 4 = 28 bytes
        uint96 goal;
        uint96 totalRaised;
        uint32 contributorCount;
        // Slot 2+: dynamic string
        string metadataCid;
    }

    mapping(uint256 => Campaign) private _campaigns;
    mapping(uint256 => mapping(address => uint96)) private _contributions;
    mapping(uint256 => mapping(address => bool)) private _rewardClaimed;
    uint256 private _campaignCount;
```

**Технічне пояснення:** замість 6 окремих 32-байтових слотів (`uint256`) поля структури `Campaign` щільно упаковано у **2 фіксовані слоти** (`Slot 0` = 29 байт, `Slot 1` = 28 байт) + динамічний рядок `metadataCid` (де зберігається виключно IPFS CIDv1). Тип `uint96` вміщує до `~79.2 × 10^9 ETH`, що з великим запасом перекриває всю пропозицію ETH, а `uint64` для Unix timestamp достатній на сотні мільярдів років. Це дало до `−41.69%` економії газу на `contribute` (детальніше у Розділі 4).

---

### 2. Виведення коштів автором — `withdrawFunds` (`contracts/Crowdfunding.sol`, рядки 210–228)

```solidity
    /// @inheritdoc ICrowdfunding
    function withdrawFunds(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        address creator = campaign.creator;
        if (msg.sender != creator) revert NotCampaignCreator(campaignId, msg.sender);

        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Successful) {
            revert InvalidCampaignState(campaignId, CampaignState.Successful, currentState);
        }

        uint256 amount = campaign.totalRaised;
        campaign.state = CampaignState.PaidOut;
        emit FundsWithdrawn(campaignId, creator, amount);

        (bool success, ) = payable(creator).call{value: amount}("");
        if (!success) revert EthTransferFailed(creator, amount);
    }
```

**Пояснення (CEI + Pull Payment + `nonReentrant` + `whenNotPaused`):**
1. **Checks (рядки 211–220):** перевіряються існування кампанії, належність `msg.sender == creator` та поточний стан `CampaignState.Successful`.
2. **Effects (рядки 222–224):** незворотний перехід `campaign.state = CampaignState.PaidOut` та емісія `FundsWithdrawn` відбуваються строго **до** передачі керування зовнішній адресі.
3. **Interactions (рядки 226–227):** ETH надсилається через сучасний безпечний `.call{value: amount}("")` (сумісний зі смарт-гаманцями після EIP-1884) з обов'язковою перевіркою `if (!success) revert EthTransferFailed(...)`.

---

### 3. Повернення внеску вкладнику — `claimRefund` (`contracts/Crowdfunding.sol`, рядки 231–248)

```solidity
    /// @inheritdoc ICrowdfunding
    function claimRefund(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Failed) {
            revert InvalidCampaignState(campaignId, CampaignState.Failed, currentState);
        }

        uint256 contributed = _contributions[campaignId][msg.sender];
        if (contributed == 0) revert NothingToRefund(campaignId, msg.sender);

        _contributions[campaignId][msg.sender] = 0;
        emit RefundClaimed(campaignId, msg.sender, contributed);

        (bool success, ) = payable(msg.sender).call{value: contributed}("");
        if (!success) revert EthTransferFailed(msg.sender, contributed);
    }
```

**Пояснення (Pull Payment + захист від Reentrancy):** кожен вкладник проваленої кампанії забирає кошти власною транзакцією (ізоляція від Block Gas Limit DoS і від шкідливих контрактів-отримувачів). Обнулення `_contributions[campaignId][msg.sender] = 0` (рядок 243) і модифікатор `nonReentrant` (рядок 231) гарантують подвійний захист від повторного входу.

---

### 4. Нарахування ERC-20 винагород — `claimReward` (`contracts/Crowdfunding.sol`, рядки 251–271)

```solidity
    /// @inheritdoc ICrowdfunding
    function claimReward(uint256 campaignId) external whenNotPaused nonReentrant {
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

        uint256 rewardAmount = contributed * rewardRate;
        _rewardClaimed[campaignId][msg.sender] = true;
        emit RewardClaimed(campaignId, msg.sender, rewardAmount);

        rewardToken.mint(msg.sender, rewardAmount);
    }
```

**Пояснення:** вкладник може отримати ERC-20 винагороду `CFR` незалежно від того, чи вже вивів автор кошти (`Successful` або `PaidOut`). Прапорець `_rewardClaimed[campaignId][msg.sender] = true` фіксується до міжконтрактного виклику `rewardToken.mint(...)` через інтерфейс `IRewardToken`.

---

### 5. Пагіноване читання кампаній — `getCampaigns` (`contracts/Crowdfunding.sol`, рядки 290–312)

```solidity
    /// @inheritdoc ICrowdfunding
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

**Пояснення:** жорстке обмеження `MAX_PAGE_SIZE = 50` (рядок 18 і 294) гарантує обмежений розмір циклу та передбачувану вартість RPC-виклику незалежно від загальної кількості створених кампаній; аналогічний підхід застосовано в `CreatorRegistry.getCreators(offset, limit)` (`CreatorRegistry.sol`, рядки 130–151).

---

### 6. Аварійна зупинка критичних функцій (`Pausable`)

- У **`Crowdfunding.sol`** (рядки 274–281) та **`CreatorRegistry.sol`** (рядки 108–115) функції `pause()` та `unpause()` захищені модифікатором `onlyRole(PAUSER_ROLE)`. Усі функції запису позначені `whenNotPaused`.
- У **`RewardToken.sol`** (рядки 40–52) функції `pause()` та `unpause()` захищені `onlyRole(DEFAULT_ADMIN_ROLE)`, а `whenNotPaused` застосовано як до `mint()`, так і до внутрішнього `_update(...)`, що під час інциденту блокує будь-який рух токенів `CFR`.
