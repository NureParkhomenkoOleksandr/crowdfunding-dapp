# Посібник із розгортання та верифікації CrowdFund dApp у мережі Ethereum Sepolia (PZ2-04)

> **Швидкий старт із перевикористанням існуючої інфраструктури ЛР №1–4 (`hybrid-image-storage`):**
> Якщо на цьому ПК вже виконувалися ЛР №1–4, нові реєстрації на Alchemy, Etherscan чи Pinata **не потрібні**:
> 1. **Sepolia RPC, Etherscan та тестові гаманці** вже налаштовані у локальному `C:\Users\havch\source\repos\hybrid-image-storage\.env` — вручну перенесіть звідти `SEPOLIA_RPC_URL`, `ETHERSCAN_API_KEY` та `SEPOLIA_PRIVATE_KEY` у `c:\Users\havch\crowdfunding-dapp\.env` (`SEPOLIA_PRIVATE_KEY` підтримується напряму без перейменування!).
> 2. **MetaMask** вже встановлено у профілі браузера **Google Chrome `Profile 3`**.
> 3. **Реальний вузол IPFS Kubo `v0.43.1`** уже є на ПК без завантаження:
>    - нативний `ipfs.exe`: `$env:IPFS_PATH="$PWD\.kubo-repo"; & "C:\Users\havch\source\repos\hybrid-image-storage\runtime\tools\kubo\ipfs.exe" daemon --offline` (шлюз `8088`, API `5001`), або
>    - Docker Compose: `docker compose -f docker-compose.ipfs.yml up -d` (використовує кешований образ `ipfs/kubo:v0.43.1`, порт шлюзу `8088`).
>    У `.env` задайте `IPFS_MODE=kubo`, `IPFS_API_URL=http://127.0.0.1:5001`, `IPFS_GATEWAY_URL=http://127.0.0.1:8088/ipfs`.

Цей посібник містить покрокову інструкцію для виконання етапу **PZ2-04** — розгортання трьох виробничих смарт-контрактів (`CreatorRegistry`, `RewardToken`, `Crowdfunding`) у публічній тестовій мережі **Ethereum Sepolia (`chainId: 11155111`)**, верифікації вихідного коду на **Sepolia Etherscan**, налаштування реального IPFS-сховища та підключення індексатора подій і вебінтерфейсу.

> **Важливо:** навчальні вразливі контракти з каталогу `contracts/test/` (`VulnerableCrowdfunding.sol`, `ReentrancyAttacker.sol`, `CrowdfundingBaseline.sol`, `CrowdfundingOpt1.sol`) **ніколи не розгортаються** у Sepolia — скрипт `scripts/deploy.ts` деплоїть виключно три виробничі контракти.

---

## 0. Обов'язкові правила безпеки (прочитайте перед початком)

1. **Використовуйте виключно окремий тестовий акаунт MetaMask (throwaway account):**
   - На цьому акаунті має бути **0 ETH в Ethereum Mainnet** і жодних реальних активів у будь-якій основній мережі (Mainnet, Arbitrum, Polygon тощо).
   - Не використовуйте seed-фразу або приватний ключ особистого гаманця.
2. **Ніколи не комітьте файл `.env` у Git:**
   - Файл `.env` уже внесено до `.gitignore`. Перед кожним `git add` / `git commit` перевіряйте `git status`.
3. **Ніколи не вставляйте приватні ключі, seed-фрази або `PINATA_JWT` у чати, скріншоти, код, звіти чи логи:**
   - У звіті та на захисті демонструйте лише публічні адреси контрактів, публічні адреси акаунтів, хеші транзакцій та посилання на Sepolia Etherscan.
4. **Не виконуйте жодних операцій у Ethereum Mainnet (`chainId: 1`):**
   - Завжди перевіряйте, що активна мережа — **Sepolia (`11155111`)** або локальна **Hardhat (`31337`)**.

---

## Крок 1. Отримання `SEPOLIA_RPC_URL`

Для надсилання транзакцій і читання стану Sepolia потрібен JSON-RPC ендпоінт. Оберіть один із варіантів:

### Варіант 1 (рекомендований для стабільної роботи та індексатора): Alchemy або Infura
1. Зареєструйте безкоштовний акаунт на [Alchemy](https://www.alchemy.com/) або [Infura](https://www.infura.io/).
2. Створіть новий проєкт/застосунок для мережі **Ethereum Sepolia**.
3. Скопіюйте HTTPS RPC URL, наприклад:
   - Alchemy: `https://eth-sepolia.g.alchemy.com/v2/<YOUR_API_KEY>`
   - Infura: `https://sepolia.infura.io/v3/<YOUR_PROJECT_ID>`

### Варіант 2 (без реєстрації, базовий): PublicNode
- Можна використати безкоштовний публічний RPC-вузол, уже вказаний у `.env.example`:
  ```env
  SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
  ```
- **Примітка:** публічні RPC-вузли можуть мати суворіші ліміти запитів (rate limits) під час інтенсивного сканування логів індексатором; для захисту зручніше мати персональний ключ Alchemy/Infura.

---

## Крок 2. Створення тестового акаунта MetaMask, експорт ключа та отримання Sepolia ETH

### 2.1. Створення окремого тестового акаунта
1. Відкрийте розширення **MetaMask** у браузері.
2. У списку мереж увімкніть відображення тестових мереж (**Show test networks**) та оберіть **Sepolia**.
3. Натисніть на селектор акаунта -> **Add account or hardware wallet** -> **Add a new account** (наприклад, назвіть його `Sepolia Deployer (Test)`).
   - Для повної демонстрації двох акаунтів на захисті створіть також другий тестовий акаунт, наприклад `Sepolia Backer (Test)`.
4. Переконайтеся, що обидва акаунти не містять реальних коштів у Mainnet.

### 2.2. Експорт приватного ключа (`DEPLOYER_PRIVATE_KEY`)
1. У MetaMask оберіть акаунт `Sepolia Deployer (Test)`.
2. Натисніть меню (`⋮`) -> **Account details** -> **Show private key**.
3. Введіть пароль MetaMask і скопіюйте 64-символьний hex-ключ.
4. У файлі `.env` додайте префікс `0x` (якщо його немає):
   ```env
   DEPLOYER_PRIVATE_KEY=0x<64_hex_символи_тестового_ключа>
   ```

### 2.3. Отримання безкоштовного тестового Sepolia ETH (~0.05 ETH)
Для розгортання всіх трьох виробничих контрактів (`CreatorRegistry` ~1.33M gas, `RewardToken` ~0.86M gas, `Crowdfunding` ~1.82M gas), надання `MINTER_ROLE` та тестових транзакцій достатньо **~0.05 Sepolia ETH** (на акаунт вкладника бажано також мати ~0.02–0.05 Sepolia ETH).

Надійні безкоштовні крани (faucets):
1. **Google Cloud Web3 Sepolia Faucet:** `https://cloud.google.com/application/web3/faucet/ethereum/sepolia` (видає 0.05 Sepolia ETH на добу без вимоги балансу в Mainnet, потрібен лише Google-акаунт).
2. **Alchemy Sepolia Faucet:** `https://www.alchemy.com/faucets/ethereum-sepolia` (потрібен акаунт Alchemy).
3. **Sepolia PoW Faucet:** `https://sepolia-faucet.pk910.de/` (дозволяє «намайнити» тестовий ETH у браузері без реєстрації).

Перевірте надходження коштів у MetaMask (мережа Sepolia) або на `https://sepolia.etherscan.io/address/<ВАША_АДРЕСА>`.

---

## Крок 3. Отримання безкоштовного API-ключа Etherscan (`ETHERSCAN_API_KEY`)

Для автоматичної верифікації вихідного коду контрактів на Sepolia Etherscan (вимога **M17**):
1. Зареєструйте безкоштовний акаунт на [etherscan.io](https://etherscan.io/register) та підтвердіть електронну пошту.
2. Перейдіть у розділ **API Dashboard / API Keys** (`https://etherscan.io/apidashboard` або `https://etherscan.io/myapikey`).
3. Натисніть **+ Add** і створіть новий API-ключ (наприклад, `crowdfund-sepolia`).
4. **Примітка про Etherscan API V2:** єдиний API-ключ Etherscan API V2 працює одночасно для Ethereum Mainnet і всіх підтримуваних тестових мереж, включаючи **Sepolia (`chainId=11155111`)**.
5. Запишіть ключ у `.env`:
   ```env
   ETHERSCAN_API_KEY=<ВАШ_ETHERSCAN_API_KEY>
   ```

---

## Крок 4. Налаштування реального IPFS-сховища (Додаткове завдання № 1)

Модуль `ipfs/ipfsService.ts` підтримує три режими:
- `pinata` — **реальне публічне IPFS-сховище** (рекомендовано для Sepolia та захисту: CID відкривається на будь-якому публічному шлюзі `https://gateway.pinata.cloud/ipfs/<CID>` та `https://ipfs.io/ipfs/<CID>`).
- `kubo` — **реальний локальний вузол IPFS Kubo** через Docker (локальний IPFS daemon на портах `5001` API та `8080` Gateway).
- `local` — офлайн контентно-адресоване сховище CIDv1 у папці `.ipfs-store/` (призначене для автономних локальних тестів та швидкого офлайн-демо; не підходить для публічного відкриття CID із Sepolia через сторонні шлюзи).

### Варіант A (рекомендований для Sepolia): Pinata (`IPFS_MODE=pinata`)
1. Зареєструйте безкоштовний акаунт на [app.pinata.cloud](https://app.pinata.cloud/).
2. Перейдіть у меню **Developers -> API Keys** -> **New Key**.
3. Надайте права на пінінг (`pinJSONToIPFS` / `Admin` для тестового ключа) та збережіть згенерований **JWT**.
4. Додайте параметри у `.env`:
   ```env
   IPFS_MODE=pinata
   PINATA_JWT=<ВАШ_PINATA_JWT>
   ```
   За замовчуванням сервіс використовуватиме публічний шлюз `https://gateway.pinata.cloud/ipfs` (за потреби можна задати власний виділений шлюз через `PINATA_GATEWAY_URL`).

### Варіант B (альтернатива): Локальний вузол IPFS Kubo у Docker (`IPFS_MODE=kubo`)
Якщо у вас встановлено Docker Desktop:
1. Запустіть локальний контейнер IPFS Kubo:
   ```powershell
   docker compose -f docker-compose.ipfs.yml up -d
   ```
2. Перевірте доступність Kubo API:
   ```powershell
   Invoke-RestMethod -Method Post http://127.0.0.1:5001/api/v0/version
   ```
3. Вкажіть у `.env`:
   ```env
   IPFS_MODE=kubo
   IPFS_API_URL=http://127.0.0.1:5001
   IPFS_GATEWAY_URL=http://127.0.0.1:8080/ipfs
   ```

---

## Крок 5. Точна послідовність команд розгортання та верифікації

### 5.1. Створення та заповнення `.env`
У Git Bash / Linux / macOS:
```bash
cp .env.example .env
```
У Windows PowerShell:
```powershell
Copy-Item .env.example .env
```
Відкрийте `.env` та заповніть щонайменше:
- `SEPOLIA_RPC_URL`
- `DEPLOYER_PRIVATE_KEY` (тестовий ключ із префіксом `0x`)
- `ETHERSCAN_API_KEY`
- `IPFS_MODE=pinata` та `PINATA_JWT` (або `IPFS_MODE=kubo`)
- За бажанням перевірте параметри токенів (за замовчуванням: `REWARD_TOKEN_NAME=CrowdFund Reward`, `REWARD_TOKEN_SYMBOL=CFR`, `REWARD_RATE=100`).
- Якщо потрібно автоматично зареєструвати адресу деплоєра як першого активного автора у Sepolia, можна додатково встановити `REGISTER_DEPLOYER_CREATOR=true` (інакше автора можна зареєструвати вручну через вкладку «Адміністрування» у вебінтерфейсі).

### 5.2. Попередня перевірка готовності (Preflight)
**Обов'язково виконайте до витрачання тестового ETH:**
```powershell
npm run preflight:sepolia
```
Скрипт перевіряє:
- валідність змінних середовища (формат `DEPLOYER_PRIVATE_KEY`, наявність `SEPOLIA_RPC_URL` та `ETHERSCAN_API_KEY`);
- з'єднання з Sepolia RPC і відповідність `chainId === 11155111`;
- достатній баланс тестового ETH на адресі деплоєра;
- конфігурацію вибраного режиму IPFS (`pinata` / `kubo`).

Продовжуйте лише тоді, коли всі перевірки `preflight:sepolia` успішно пройдені.

### 5.3. Розгортання трьох виробничих контрактів у Sepolia
```powershell
npm run deploy:sepolia
```
Що виконує ця команда (`scripts/deploy.ts`):
1. Розгортає **`CreatorRegistry`** (`admin = deployer.address`).
2. Розгортає **`RewardToken`** (`name = REWARD_TOKEN_NAME`, `symbol = REWARD_TOKEN_SYMBOL`, `admin = deployer.address`).
3. Розгортає **`Crowdfunding`** (`creatorRegistry`, `rewardToken`, `rewardRate`, `admin = deployer.address`).
4. Надає роль **`MINTER_ROLE`** на `RewardToken` адресі контракту `Crowdfunding` та перевіряє `hasRole(...) == true`.
5. Експортує адреси, ABI, `chainId: 11155111` та `deployBlock` у два файли:
   - `deployments/sepolia.json`
   - `frontend/public/deployments.json`
6. Очікує 5 підтверджень блоку після розгортання `Crowdfunding` та запускає автоматичну верифікацію всіх трьох контрактів на **Sepolia Etherscan**.

### 5.4. Повторна або окрема верифікація на Etherscan та генерація звіту
Якщо Etherscan не встиг проіндексувати байткод одразу після деплою або потрібно згенерувати формалізований артефакт верифікації:
```powershell
npm run verify:sepolia
```
Команда зчитує адреси та параметри конструкторів із `deployments/sepolia.json`, верифікує всі три виробничі контракти на Sepolia Etherscan та створює файл **`evidence/deploy/sepolia-verification.md`** із реальними адресами й посиланнями `https://sepolia.etherscan.io/address/<ADDR>#code`.

### 5.5. Запуск індексатора подій та вебінтерфейсу для Sepolia

**Термінал 1 — Індексатор подій та IPFS-проксі (порт 4000):**

У Linux / macOS / Git Bash:
```bash
DEPLOYMENTS_FILE=deployments/sepolia.json npm run indexer
```
У Windows PowerShell:
```powershell
$env:DEPLOYMENTS_FILE="deployments/sepolia.json"; npm run indexer
```
Перевірте роботу індексатора: відкрийте `http://127.0.0.1:4000/health` — у відповіді мають бути `"network": "sepolia"`, `"chainId": 11155111` та обраний `"ipfsMode"` (`"pinata"` або `"kubo"`).

**Термінал 2 — Вебінтерфейс dApp (порт 5173):**
```powershell
npm run frontend:dev
```
Відкрийте у браузері `http://127.0.0.1:5173`, підключіть MetaMask у мережі **Sepolia** та виконайте повний сценарій від двох тестових акаунтів.

---

## Крок 6. Усунення типових помилок Sepolia (Troubleshooting)

| Помилка / Симптом | Ймовірна причина | Спосіб усунення |
|---|---|---|
| `insufficient funds for gas * price + value` | На адресі `DEPLOYER_PRIVATE_KEY` замало Sepolia ETH для деплою трьох контрактів і `grantRole` | Поповніть адресу через Google Cloud Web3 / Alchemy / PoW Faucet щонайменше до `0.05 Sepolia ETH` і повторно запустіть `npm run preflight:sepolia`. |
| `Etherscan: Contract source code not yet indexed` / `Unable to locate ContractCode` | Etherscan ще не проіндексував щойно створені контракти (затримка пропагації 30–90 секунд) | Зачекайте 1 хвилину та виконайте `npm run verify:sepolia`. Помилки «Already Verified» вважаються успіхом. |
| `Max rate limit reached` / HTTP `429` від Etherscan або RPC | Перевищено ліміт запитів на секунду безкоштовного тарифу | Зачекайте 30–60 секунд і повторіть `npm run verify:sepolia`. Для RPC перейдіть із публічного вузла на персональний ключ Alchemy/Infura та за потреби збільште `INDEXER_POLL_INTERVAL_MS=5000` у `.env`. |
| У вебінтерфейсі з'являється банер «Невідповідна мережа в MetaMask» | У MetaMask обрано Mainnet, Localhost `31337` або іншу мережу замість Sepolia `11155111` | Натисніть кнопку **«Перемкнути мережу»** у банері dApp (викличе `wallet_switchEthereumChain` для `0xaa36a7`) або вручну оберіть **Sepolia** у MetaMask. |
| `nonce too low` / `replacement transaction underpriced` | Попередня транзакція в Sepolia ще в mempool або локальний кеш nonce у MetaMask розсинхронізований | Дочекайтеся підтвердження попередньої транзакції на Sepolia Etherscan або виконайте **MetaMask -> Settings -> Advanced -> Clear activity tab data**. |
| `PINATA_JWT environment variable is required` або `Pinata upload failed (401)` | Не заповнено `PINATA_JWT` або ключ відкликаний / не має права `pinJSONToIPFS` | Перевірте значення `PINATA_JWT` у `.env` (без зайвих лапок і без префікса `Bearer `, оскільки сервіс додає `Bearer` автоматично) та перезапустіть `npm run indexer`. |
| `Kubo IPFS upload failed` / `ECONNREFUSED 127.0.0.1:5001` | Обрано `IPFS_MODE=kubo`, але контейнер Docker Kubo не запущено | Виконайте `docker compose -f docker-compose.ipfs.yml up -d` і перевірте порт `5001`. |
| Індексатор показує старі локальні події після переходу на Sepolia | У файлі `.indexer-state.json` залишився кеш попередньої мережі | Індексатор автоматично перевіряє `chainId` і адреси контрактів при завантаженні чекпоінта; за потреби можна явно задати окремий файл стану `INDEXER_STATE_FILE=.indexer-state-sepolia.json` або видалити `.indexer-state.json`. |
