# Фактичні результати ручної демонстрації в Ethereum Sepolia (MetaMask, 2 акаунти)

Усі дані нижче перевірено у режимі **read-only** без надсилання нових транзакцій: через Ethereum Sepolia JSON-RPC (`chainId: 11155111`, блок перевірки `12322991`), живий індексатор подій (`http://127.0.0.1:4000`, `ipfsMode: "kubo"`, `ipfsIsReal: true`), шлюз IPFS Kubo `v0.43.1` та автентичні скріншоти у `evidence/screenshots/manual-sepolia/`.

Повний машиночитний дамп: [`evidence/e2e/sepolia-manual-demo-results.json`](sepolia-manual-demo-results.json).

---

## 1. Учасники демонстрації та підсумкові баланси

| Роль у демонстрації | Назва в MetaMask | Ethereum-адреса | Ролі on-chain | Підсумковий баланс ETH | Підсумковий баланс CFR |
|---|---|---|---|---:|---:|
| Адміністратор / Автор | **CrowdFund Admin** | `0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF` | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `CREATOR_ROLE` (`active: true`) | `0.030194177782117626 ETH` | `0.0 CFR` |
| Вкладник | **CrowdFund Backer** | `0xf7DBf073DD40D8851396F6CB1d2157Ab11819345` | Вкладник (без адмін/авторських прав) | `0.043783708465551032 ETH` | `0.1 CFR` |
| Контракт ескроу | `Crowdfunding` | `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` | `MINTER_ROLE` у `RewardToken` | **`0.0 ETH`** *(усі кошти виплачено/повернуто)* | — |

---

## 2. Зареєстрований автор (`CreatorRegistry`)

- **Ім'я:** «Лабораторія Web3»
- **Адреса:** `0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF`
- **Статус:** Активний (`active: true`)
- **Блок реєстрації:** `12322536` (`2026-12-12T13:18:00.000Z`)
- **IPFS CID профілю:** `bafkreiayc4nseqn7bfkfmr3s4axgmiq6s5y76adwricfm6e6vgqycxw3tm`
- **Транзакція:** [`0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6`](https://sepolia.etherscan.io/tx/0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6)

---

## 3. Кампанія № 1 — Успішний сценарій (`PaidOut` / «Виплачено»)

- **ID / Назва:** `#1` — «Розумний сонячний датчик»
- **Категорія:** «Технології»
- **Опис (IPFS):** *«Розробка автономного датчика моніторингу навколишнього середовища із живленням від сонячної енергії. Зібрані кошти будуть спрямовані на створення та тестування прототипу.»*
- **IPFS CIDv1:** `bafkreibivxor6a5wfrz4h6nvcshw3qgz53qy4jg5mylnaqwlmxkp52idf4`
- **Ціль / Зібрано:** `0.001 ETH` / `0.001 ETH` (**100%**, вкладників: `1`)
- **Дедлайн:** `1797084888` (`2026-12-12T14:14:48.000Z`)
- **Виплата автору (`withdrawFunds`):** `0.001 ETH` у блоці **`12322883`**
- **Винагорода вкладнику (`claimReward`):** **`0.1 CFR`** у блоці **`12322888`** (`backerRewardClaimed: true`)
- **Підсумковий стан:** **`PaidOut` («Виплачено»)**

---

## 4. Кампанія № 2 — Неуспішний сценарій та повернення коштів (`Failed` / «Провалена»)

- **ID / Назва:** `#2` — «Розумна система очищення води»
- **Категорія:** «Технології»
- **Опис (IPFS):** *«Розробка компактної системи очищення води з автоматичним контролем її якості. Зібрані кошти будуть використані для закупівлі компонентів і виготовлення експериментального зразка.»*
- **IPFS CIDv1:** `bafkreibm4xnyqtzhc2cvgpwu6uj4ov2zrlssiclbr524csz5jaamlh4xvy`
- **Ціль / Зібрано:** `0.005 ETH` / `0.0005 ETH` (**10%**, вкладників: `1`)
- **Дедлайн:** `1797086424` (`2026-12-12T14:40:24.000Z`)
- **Фіналізація (`finalizeCampaign`):** перехід у **`Failed` («Провалена»)** у блоці **`12322933`**
- **Повернення вкладнику (`claimRefund`):** **`0.0005 ETH`** у блоці **`12322936`**
- **Активний внесок після повернення:** **`0.0 ETH`** (`backerActiveContributionWei: "0"`)
- **Винагорода CFR:** не нарахована (`backerRewardClaimed: false`, баланс `CFR` залишився `0.1 CFR`)
- **Підсумковий стан:** **`Failed` («Провалена»)**

---

## 5. Негативний сценарій та перевірка IPFS

- **Передчасна фіналізація Кампанії № 2 до настання дедлайну:** контракт відхилив транзакцію з помилкою `CampaignStillActive`, а інтерфейс без сирого hex відобразив зрозуміле повідомлення: **«Кампанія ще триває: фіналізація можлива лише після настання дедлайну.»** (скріншот `evidence/screenshots/manual-sepolia/sepolia-05-error.png`).
- **Перевірка IPFS у фінальному інтерфейсі:** розкрито блок «Технічні деталі» на картці Кампанії № 2 (`sepolia-12-ipfs-metadata.png`), підтверджено відображення `CIDv1` (`bafkreibm4xnyqtzhc2cvgpwu6uj4ov2zrlssiclbr524csz5jaamlh4xvy`), кнопку копіювання CID та перехід до JSON-метаданих; у блоці «Технічна інформація» (`sepolia-11-technical-info.png`) підтверджено `IPFS kubo • підключено`.

---

## 6. Хронологічний реєстр усіх 10 транзакцій та 11 подій у Sepolia

| № | Блок | Час (UTC) | Операція / Події | Кампанія | Відправник (`from`) | Сума ETH / CFR | `gasUsed` (Sepolia) | Повний Transaction Hash (Etherscan) |
|---:|---:|---|---|---:|---|---:|---:|---|
| 1 | `12322536` | `13:18:00` | `CreatorRegistered` («Лабораторія Web3») | — | `0x97ef...D2eF` | `0 ETH` | `1,244,206` | [`0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6`](https://sepolia.etherscan.io/tx/0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6) |
| 2 | `12322781` | `14:10:24` | `CampaignCreated` («Розумний сонячний датчик») | `#1` | `0x97ef...D2eF` | Ціль `0.001 ETH` | `872,956` | [`0x342c57246f3fc877e184ce316dbd20694e4b6701e995f8bc2dc7fc335f2eb8c9`](https://sepolia.etherscan.io/tx/0x342c57246f3fc877e184ce316dbd20694e4b6701e995f8bc2dc7fc335f2eb8c9) |
| 3 | `12322789` | `14:12:24` | `ContributionReceived` | `#1` | `0xf7DB...9345` | `0.001 ETH` | `153,545` | [`0x7ee9aee7c356689720051c505088e99793b717747e10514692e270e08b66400f`](https://sepolia.etherscan.io/tx/0x7ee9aee7c356689720051c505088e99793b717747e10514692e270e08b66400f) |
| 4 | `12322853` | `14:26:12` | `CampaignFinalized` (`Successful`) | `#1` | `0xf7DB...9345` | `0.001 / 0.001 ETH` | `259,219` | [`0x3a19021446f533b58547e3f13b1a33b8913debd245f33c19fb0d56cba0a3e969`](https://sepolia.etherscan.io/tx/0x3a19021446f533b58547e3f13b1a33b8913debd245f33c19fb0d56cba0a3e969) |
| 5 | `12322883` | `14:32:12` | `FundsWithdrawn` (`PaidOut`) | `#1` | `0x97ef...D2eF` | `0.001 ETH` | `51,187` | [`0x9b03fb2e9f2fad6b2dbc48efda53cc4e2939384e34b6c0e5072016bf6537f4ae`](https://sepolia.etherscan.io/tx/0x9b03fb2e9f2fad6b2dbc48efda53cc4e2939384e34b6c0e5072016bf6537f4ae) |
| 6 | `12322888` | `14:33:24` | `RewardClaimed` + `RewardsMinted` *(2 події)* | `#1` | `0xf7DB...9345` | `0.1 CFR` | `585,024` | [`0xcdc6f55a18e7a814512a47c3abc7bd4311134da6b967d41ee8d58d69a050dd62`](https://sepolia.etherscan.io/tx/0xcdc6f55a18e7a814512a47c3abc7bd4311134da6b967d41ee8d58d69a050dd62) |
| 7 | `12322900` | `14:36:00` | `CampaignCreated` («Розумна система очищення води») | `#2` | `0x97ef...D2eF` | Ціль `0.005 ETH` | `775,048` | [`0x16e48dd315ec3044f3b25b6f57d3d93094af9bac9145413f641f08847e42dd47`](https://sepolia.etherscan.io/tx/0x16e48dd315ec3044f3b25b6f57d3d93094af9bac9145413f641f08847e42dd47) |
| 8 | `12322902` | `14:36:36` | `ContributionReceived` | `#2` | `0xf7DB...9345` | `0.0005 ETH` | `153,545` | [`0x89d0ce020f3e01df794abb96e8069958a1385abc9d3e97c3e975ff4bfbc43909`](https://sepolia.etherscan.io/tx/0x89d0ce020f3e01df794abb96e8069958a1385abc9d3e97c3e975ff4bfbc43909) |
| 9 | `12322933` | `14:42:48` | `CampaignFinalized` (`Failed`) | `#2` | `0xf7DB...9345` | `0.0005 / 0.005 ETH` | `216,235` | [`0x5a29c63303dc7272743d60a62c00a76ea42d64244fa6768b571649c176c155cf`](https://sepolia.etherscan.io/tx/0x5a29c63303dc7272743d60a62c00a76ea42d64244fa6768b571649c176c155cf) |
| 10 | `12322936` | `14:43:24` | `RefundClaimed` | `#2` | `0xf7DB...9345` | `0.0005 ETH` | `49,002` | [`0xcc3bd0ba5a97e9908ec75f656192bca190002bb7d67e2a86e61f813fba344c25`](https://sepolia.etherscan.io/tx/0xcc3bd0ba5a97e9908ec75f656192bca190002bb7d67e2a86e61f813fba344c25) |

*Примітка щодо газу в Sepolia:* підвищений `gasUsed` у Sepolia порівняно з локальними вимірами Hardhat (`shanghai`) зумовлений дією EIP-8037 (оновлення Glamsterdam у тестовій мережі Sepolia, що підвищує вартість створення нових слотів storage), а також делегуванням викликів у MetaMask (EIP-7702 для окремих транзакцій). Локальні бенчмарки Hardhat та фактичні чеки Sepolia наведені окремо без змішування.
