# Розділ 5. Реалізація додаткових завдань: IPFS-метадані та мінімальний індексатор подій — CrowdFund dApp

Відповідно до правил методички обрано й повністю реалізовано **рівно два додаткових завдання**:
1. Зберігання метаданих кампаній в **IPFS** із фіксацією в смарт-контракті виключно контентного ідентифікатора **CIDv1** (`bafkrei...`).
2. Власний **мінімальний індексатор подій** (історичний backfill + жива синхронізація, дедуплікація) та відображення вкладки **«Історія операцій»** у вебінтерфейсі.

---

## 5.1. Додаткове завдання № 1 — Зберігання метаданих кампаній в IPFS

### Архітектура та модуль `ipfs/ipfsService.ts`
- **Канонічна схема метаданих:** `{ schemaVersion: "1.0.0", title, description, category, image?, createdAt }` із детермінованою серіалізацією (`serializeMetadata`), що гарантує незмінність байтового представлення та ідентичний CID для однакового вмісту.
- **Детерміноване обчислення CIDv1:** функція `computeCidV1` формує специфікаційний бінарний заголовок **IPFS CIDv1**:
  - `version = 0x01`,
  - `codec = 0x55` (`raw`),
  - `multihash = 0x12 0x20 <SHA-256 digest>`,
  - кодування RFC 4648 lowercase base32 із multibase-префіксом `b` → формат **`bafkrei...`**, повністю еквівалентний команді `ipfs add --cid-version=1 --raw-leaves`.
- **Криптографічна перевірка цілісності:** під час кожного читання (`fetchMetadata`) сервіс повторно обчислює CIDv1 отриманих байтів і порівнює його із запитаним; за будь-якої підміни вмісту викидається помилка `IpfsIntegrityError`.
- **Зберігання в блокчейні:** у `contracts/Crowdfunding.sol` (`struct Campaign`, рядок 40) та `contracts/CreatorRegistry.sol` (`struct CreatorProfile`) у блокчейні зберігається **виключно рядок `metadataCid`** — жодних довгих описів чи зображень у storage EVM.
- **Три підтримувані режими роботи з прозорою індикацією `ipfsIsReal`:**
  1. **`kubo` (`isRealIpfs = true`):** реальний вузол IPFS Kubo (`POST /api/v0/add?cid-version=1&raw-leaves=true&pin=true`), звірка повернутого CID з локально обчисленим, читання через HTTP-шлюз із автоматичним fallback на RPC `/api/v0/cat`.
  2. **`pinata` (`isRealIpfs = true`):** публічний IPFS-пінінг через Pinata REST API (`pinJSONToIPFS`, `cidVersion: 1`) із multi-gateway fallback (`gateway.pinata.cloud` → `ipfs.io` → `dweb.link`).
  3. **`local` (`isRealIpfs = false`):** офлайн-сховище `.ipfs-store/<cid>.json` виключно для автономних unit/CLI-тестів без зовнішнього демона (прозоро маркується як локальне сховище, а не P2P-мережа).

### Жива перевірка на реальному вузлі IPFS Kubo `v0.43.1`
Для перевірки запущено реальний Docker-контейнер **`crowdfund-ipfs-kubo`** (`docker-compose.ipfs.yml`, образ **`ipfs/kubo:v0.43.1`**, агент `kubo/0.43.1/acc53c0/docker`) у повному мережевому режимі (**21 активний P2P-пір**). Перевірка виконана скриптом `scripts/verify-kubo-integration.ts` (`npm run verify:kubo`), результати збережено у `evidence/ipfs/kubo-live-integration.json` та `.txt`:

| Параметр перевірки | Фактичне перевірене значення |
|---|---|
| **Контейнер / Версія** | `crowdfund-ipfs-kubo` (`ipfs/kubo:v0.43.1`, `kubo/0.43.1/acc53c0/docker`) |
| **Режим та P2P-мережа** | `ipfsMode: "kubo"`, `isRealIpfs: true`, **21 активний P2P-пір** |
| **Kubo PeerID** | `12D3KooWGzrCJdmoEek2NvZCteKXJuLmw8UdbPGNZKAhQLnmhUdU` |
| **RPC API / HTTP Gateway** | `http://127.0.0.1:5001` / `http://127.0.0.1:8088/ipfs` |
| **Завантажений CIDv1** | `bafkreih65rnvi5ex7azigo3bp4uz2ftnjeu4jd7hacun4mvryerc36army` |
| **Статус пінінгу** | `pinType: "recursive"`, розмір payload `258` байт |
| **Перевірка HTTP-шлюзу** | `gatewayFetchVerified: true` (`http://127.0.0.1:8088/ipfs/bafkreih65rnvi5ex7azigo3bp4uz2ftnjeu4jd7hacun4mvryerc36army`) |
| **Перевірка RPC `/api/v0/cat`** | `rpcCatFetchVerified: true`, `cidv1IntegrityVerified: true` (SHA-256 CIDv1 збігається) |

Додатково весь набір браузерних E2E-тестів Playwright (**10/10 PASSED**, `evidence/e2e/playwright-e2e-results.json`) виконано саме з **`IPFS_MODE=kubo`**: у сценарії `T04` метадані кампанії #1 завантажено через Kubo з отриманням реального CID `bafkreib7cgxv2nho47oexytoci4y5pjueeuapn24rdg57aghp2vmckiffm`, а у вкладці UI відображено бейдж **`IPFS: kubo (мережа)`**.

---

## 5.2. Додаткове завдання № 2 — Власний мінімальний індексатор подій та історія операцій

### Архітектура та модулі `indexer/eventIndexer.ts`, `indexer/server.ts`
- **Без надлишкової СУБД (принцип KISS):** індексатор реалізований як легковагий Node.js/TypeScript сервіс із in-memory індексом (`Map<string, IndexedEvent>`) та атомарним JSON-чекпоінтом `.indexer-state.json` (із прив'язкою до `network`, `chainId` та адрес усіх трьох контрактів).
- **12 відстежуваних подій трьох контрактів (`TRACKED_EVENTS` у `indexer/eventIndexer.ts`, рядки 77–94):**
  - `Crowdfunding` (8 подій): `CampaignCreated`, `ContributionReceived`, `CampaignFinalized`, `FundsWithdrawn`, `RefundClaimed`, `RewardClaimed`, `Paused`, `Unpaused`;
  - `CreatorRegistry` (3 події): `CreatorRegistered`, `CreatorStatusUpdated`, `CreatorMetadataUpdated`;
  - `RewardToken` (1 подія): `RewardsMinted`.
- **Історичний backfill + жива синхронізація:**
  - `EventIndexer` зчитує адреси, ABI та `deployBlock` із `deployments/<network>.json`;
  - виконує історичне вичитування через **`provider.getLogs`** чанками по **`2000` блоків** (`chunkSize = 2000`) за фільтром `address` + `topics[0]` (безпечно для публічних RPC із лімітом діапазону блоків);
  - у фоновому режимі опитує нові блоки з інтервалом `INDEXER_POLL_INTERVAL_MS` (за замовчуванням `2000` мс) і кешує `blockTimestamp` для кожного блоку.
- **Гарантована дедуплікація (`0` дублікатів):**
  - кожна подія має унікальний ідентифікатор `${transactionHash.toLowerCase()}:${logIndex}`;
  - перевірено в `test/IpfsAndIndexer.test.ts` та в `evidence/e2e/local-e2e-summary.json`: первинна синхронізація блоків `1..19` проіндексувала `13` подій, повторна синхронізація з блоку розгортання додала **`0` нових записів** (`totalIndexed` залишилось `13`, `deduplicationPassed: true`).
- **HTTP REST API (`indexer/server.ts`, порт `4000`):**
  - `GET /health` — статус сервісу, `network`, `chainId`, `lastSyncedBlock`, `indexedEventsCount`, `ipfsMode`, `ipfsIsReal`, `ipfsGatewayUrl`;
  - `GET /api/events?campaignId=&eventName=&actor=&contractName=&limit=` — фільтрований список подій із часовими мітками `blockTimestamp`, посиланнями на `transactionHash` та загальним лічильником `totalIndexed`;
  - `POST /api/ipfs` та `GET /ipfs/:cid` — проксі для завантаження й верифікованого читання JSON-метаданих кампаній (ліміт тіла запиту `256 KB`).

### Жива робота індексатора проти Ethereum Sepolia + IPFS Kubo
Індексатор і вебінтерфейс перевірено наживо проти розгорнутих контрактів у **Ethereum Sepolia (`chainId: 11155111`)** разом із реальним контейнером **IPFS Kubo `v0.43.1`**. Фактична відповідь `GET /health` (`evidence/indexer/sepolia-health-response.json`):

```json
{
  "status": "ok",
  "network": "sepolia",
  "chainId": 11155111,
  "lastSyncedBlock": 12322354,
  "indexedEventsCount": 0,
  "ipfsMode": "kubo",
  "ipfsIsReal": true,
  "ipfsGatewayUrl": "http://127.0.0.1:8088/ipfs"
}
```

### Візуальні докази у комплекті скріншотів
- **`materials/PZ2_FINAL/screenshots/sepolia-indexer-kubo-live.png`** — вебінтерфейс, підключений до реальної мережі **Sepolia (`chainId: 11155111`)**, де активна вкладка «Історія операцій» відображає живий статус індексатора (`IPFS: kubo (мережа)`).
- **`materials/PZ2_FINAL/screenshots/06-indexer-operation-history.png`** — вкладка **«Історія операцій»** під час браузерного E2E-прогону з `IPFS_MODE=kubo`, де видно живий індикатор (`Індексатор активний (блок #18 • IPFS: kubo (мережа))`), 13 проіндексованих подій із часовими мітками та фільтрацію за `ID кампанії = 1` (5 рядків).
