# Опис скріншотів комплекту звіту (`materials/PZ2_FINAL/screenshots/`)

У цьому каталозі зібрано **11 автентичних скріншотів**, автоматично скопійованих із каталогу перевірених доказів `evidence/screenshots/` (жодного вигаданого чи згенерованого зображення). Також нижче наведено точні назви файлів для ручних скріншотів, які користувач може додати після проходження Etherscan / термінала / MetaMask на Sepolia.

---

## 1. Наявні 11 автентичних скріншотів (уже в цьому каталозі)

| № | Назва файлу | Розмір (байт) | Що зображено | Де згадано у звіті |
|---|---|---:|---|---|
| 1 | `01-wrong-network-banner.png` | `105,753` | Попереджувальний банер неправильної мережі в MetaMask та кнопка перемикання (`Playwright T02`) | Розділ 1 (`M18`), Розділ 3, Розділ 6 |
| 2 | `02-admin-panel.png` | `169,796` | Вкладка «Адміністрування»: реєстрація автора та таблиця зареєстрованих авторів (`Playwright T03`) | Розділ 3, Розділ 6 |
| 3 | `03-campaign-created-ipfs.png` | `130,453` | Створення Кампанії #1 із реальним IPFS Kubo `CIDv1` (`bafkrei...`) і завантаженням метаданих (`Playwright T04`) | Розділ 3, Розділ 5, Розділ 6 |
| 4 | `04-error-decoding-uk.png` | `128,666` | Декодування власних помилок контракту українською мовою без жодного сирого hex (`Playwright T06`) | Розділ 1 (`M20`), Розділ 3, Розділ 6 |
| 5 | `05-campaigns-paidout-and-failed.png` | `158,452` | Картки кампаній у станах «Виплачено» (`PaidOut`) та «Провалена» (`Failed`) після pull-виплати та pull-повернення (`Playwright T08`) | Розділ 3, Розділ 6 |
| 6 | `06-indexer-operation-history.png` | `152,537` | Вкладка «Історія операцій»: статус `Індексатор активний (блок #18 • IPFS: kubo (мережа))`, 13 подій, фільтрація за кампанією #1 (`Playwright T10`) | Розділ 1 (`A02`), Розділ 3, Розділ 5, Розділ 6 |
| 7 | `coverage-contracts-html.png` | `27,334` | HTML-звіт `solidity-coverage` по трьох виробничих контрактах (`100% Stmts, 98.81% Branch, 100% Funcs, 100% Lines`) | Розділ 1 (`M11`), Розділ 3 |
| 8 | `coverage-html-report.png` | `17,772` | Загальна підсумкова сторінка HTML-звіту `solidity-coverage` | Розділ 3 |
| 9 | `sepolia-ui-live.png` | `104,696` | Вебінтерфейс CrowdFund dApp, підключений наживо до контрактів у Ethereum Sepolia (`chainId: 11155111`) | Розділ 1 (`M19`), Розділ 4, Розділ 6 |
| 10 | `sepolia-indexer-kubo-live.png` | `120,590` | Жива робота вкладки «Історія операцій» проти Ethereum Sepolia (`11155111`) разом із реальним IPFS Kubo `v0.43.1` | Розділ 5, Розділ 6 |
| 11 | `ui-campaigns-live.png` | `123,509` | Каталог кампаній у локальному живому режимі (після CLI E2E `demo:local`) | Розділ 6 |

---

## 2. Рекомендовані назви файлів для ручних скріншотів (залишкові кроки користувача)

Після ручного зняття скріншотів збережіть їх у цей самий каталог `materials/PZ2_FINAL/screenshots/` під наведеними нижче іменами:

### А. Верифікований код у Sepolia Etherscan (відкрити у звичайному браузері)
- `etherscan-01-creator-registry.png` — `https://sepolia.etherscan.io/address/0x2c4670C6aa68F935bEa0efD57374BE50Cd84FE3e#code`
- `etherscan-02-reward-token.png` — `https://sepolia.etherscan.io/address/0x82837F6Af510246bf61a7B7480FdEc26153aca50#code`
- `etherscan-03-crowdfunding.png` — `https://sepolia.etherscan.io/address/0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7#code`

### Б. Термінальні скріншоти CLI-інструментів (за бажанням для звіту; текстові логи вже у `evidence/`)
- `terminal-01-tests-52.png` — вивід команди `npm test` (52 passing)
- `terminal-02-slither.png` — вивід команди `npm run slither` (0 High / 0 Medium)
- `terminal-03-gas-benchmark.png` — вивід команди `npm run gas:benchmark` (таблиця оптимізацій «до і після»)

### В. Ручний інтерактивний прогін MetaMask у Sepolia (Chrome `Profile 3`, 2 акаунти, інструкція в `../06-defense-and-qa.md`)
- `sepolia-01-metamask-connect-and-network.png` — виявлення неправильної мережі та підключення `Account 1` у Sepolia
- `sepolia-02-register-creator.png` — реєстрація `Account 1` як активного автора у Sepolia
- `sepolia-03-campaign1-created-ipfs.png` — створення Кампанії #1 (`0.001 ETH`, `2 хв`) із реальним IPFS Kubo `CIDv1`
- `sepolia-04-backer2-contribute-and-error.png` — внесок `0.001 ETH` від `Account 2` та декодована помилка `CampaignStillActive` українською
- `sepolia-05-campaign1-paidout-and-cfr.png` — фіналізація #1, pull-виведення `0.001 ETH` автором (`PaidOut`) та отримання `0.10 CFR` вкладником
- `sepolia-06-campaign2-failed-refund.png` — провал Кампанії #2 (`0.01 ETH` ціль, `0.0005 ETH` внесок) та pull-повернення `0.0005 ETH`
- `sepolia-07-indexer-history-live.png` — вкладка «Історія операцій» із реальними подіями Sepolia та фільтрацією без дублікатів
