# Розділ 7. Фактичні результати ручної демонстрації в Ethereum Sepolia (MetaMask, 2 акаунти) — CrowdFund dApp

Цей розділ фіксує документально підтверджені результати повної інтерактивної демонстрації застосунку **CrowdFund dApp** у публічній тестовій мережі **Ethereum Sepolia (`chainId: 11155111`)** через реальне розширення **MetaMask** із двома акаунтами. Усі адреси, хеші транзакцій, номери блоків, суми та кінцеві стани перевірено у режимі read-only проти Sepolia RPC, живого індексатора та IPFS Kubo `v0.43.1` (`evidence/e2e/sepolia-manual-demo-results.json`).

---

## 7.1. Акаунти демонстрації та підсумкові баланси

| Роль | Акаунт MetaMask | Адреса | Ролі у смарт-контрактах | Підсумковий ETH | Підсумковий CFR |
|---|---|---|---|---:|---:|
| Адміністратор / Автор | **CrowdFund Admin** | `0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF` | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `CREATOR_ROLE` (`active: true`) | `0.030194177782117626 ETH` | `0.0 CFR` |
| Вкладник | **CrowdFund Backer** | `0xf7DBf073DD40D8851396F6CB1d2157Ab11819345` | Вкладник | `0.043783708465551032 ETH` | `0.1 CFR` |
| Контракт ескроу | `Crowdfunding` | `0xb1053A78EAd18984D9Bd074Fa9BC2Af5187562e7` | `MINTER_ROLE` у `RewardToken` | **`0.0 ETH`** | — |

Закон збереження балансу ETH виконано точно: усі `0.001 ETH` першої кампанії виплачено автору, а всі `0.0005 ETH` другої кампанії повернено вкладнику — залишок контракту становить рівно `0.0 ETH`.

---

## 7.2. Пройдені сценарії

1. **Реєстрація автора (`CreatorRegistry`):**
   - Автор **«Лабораторія Web3»** (`0x97ef2AB0C68D957DEB13D4FAA9fF4BfF6D3CD2eF`), статус **`Активний`**, блок `12322536`, CID профілю `bafkreiayc4nseqn7bfkfmr3s4axgmiq6s5y76adwricfm6e6vgqycxw3tm`.
2. **Кампанія № 1 — «Розумний сонячний датчик» (успішний сценарій → `PaidOut` / «Виплачено»):**
   - Категорія: **Технології**, ціль: **`0.001 ETH`**, внесок від `CrowdFund Backer`: **`0.001 ETH`** (**100%**, вкладників: `1`), IPFS CID: `bafkreibivxor6a5wfrz4h6nvcshw3qgz53qy4jg5mylnaqwlmxkp52idf4`.
   - Фіналізація (`Successful`): блок **`12322853`**.
   - Pull-виплата автору (`0.001 ETH` → `PaidOut`): блок **`12322883`**.
   - Отримання ERC-20 винагороди вкладником (**`0.1 CFR`**): блок **`12322888`** (`RewardClaimed` + `RewardsMinted`, `backerRewardClaimed: true`).
3. **Кампанія № 2 — «Розумна система очищення води» (неуспішний сценарій → `Failed` / «Провалена» + Pull Refund):**
   - Категорія: **Технології**, ціль: **`0.005 ETH`**, внесок від `CrowdFund Backer`: **`0.0005 ETH`** (**10%**, вкладників: `1`), IPFS CID: `bafkreibm4xnyqtzhc2cvgpwu6uj4ov2zrlssiclbr524csz5jaamlh4xvy`.
   - Фіналізація (`Failed`): блок **`12322933`**.
   - Pull-повернення вкладнику (`0.0005 ETH`): блок **`12322936`**.
   - Активний внесок після повернення: **`0 ETH`**; винагорода `CFR` за провалену кампанію **не нарахована** (`backerRewardClaimed: false`).
4. **Негативний сценарій (передчасна фіналізація до дедлайну):**
   - Спроба фіналізувати Кампанію № 2 до настання дедлайну відхилена контрактом (`CampaignStillActive`), інтерфейс без сирого hex відобразив: *«Кампанія ще триває: фіналізація можлива лише після настання дедлайну.»* (`screenshots/manual-sepolia/sepolia-05-error.png`).
5. **IPFS та індексатор подій:**
   - У картці Кампанії № 2 розкрито «Технічні деталі» (`sepolia-12-ipfs-metadata.png`): видно `IPFS CIDv1`, кнопку копіювання CID та посилання «Метадані ↗».
   - У вкладці «Історія операцій» (`sepolia-10-indexer-history.png`) та у «Технічній інформації» (`sepolia-11-technical-info.png`) зафіксовано всі **11 подій** без дублікатів і живий статус `IPFS kubo • підключено`.

---

## 7.3. Повний перелік транзакцій Sepolia (10 tx / 11 подій)

| № | Блок | Подія(ї) | Кампанія | Сума | `gasUsed` | Повний Transaction Hash (Sepolia Etherscan) |
|---:|---:|---|---:|---:|---:|---|
| 1 | `12322536` | `CreatorRegistered` | — | `0 ETH` | `1,244,206` | [`0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6`](https://sepolia.etherscan.io/tx/0x429a95d3f34277375a211b28f27e2067570de2562a97ad8b1072d55ea2d952b6) |
| 2 | `12322781` | `CampaignCreated` | `#1` | ціль `0.001 ETH` | `872,956` | [`0x342c57246f3fc877e184ce316dbd20694e4b6701e995f8bc2dc7fc335f2eb8c9`](https://sepolia.etherscan.io/tx/0x342c57246f3fc877e184ce316dbd20694e4b6701e995f8bc2dc7fc335f2eb8c9) |
| 3 | `12322789` | `ContributionReceived` | `#1` | `0.001 ETH` | `153,545` | [`0x7ee9aee7c356689720051c505088e99793b717747e10514692e270e08b66400f`](https://sepolia.etherscan.io/tx/0x7ee9aee7c356689720051c505088e99793b717747e10514692e270e08b66400f) |
| 4 | `12322853` | `CampaignFinalized` (`Successful`) | `#1` | `0.001 / 0.001 ETH` | `259,219` | [`0x3a19021446f533b58547e3f13b1a33b8913debd245f33c19fb0d56cba0a3e969`](https://sepolia.etherscan.io/tx/0x3a19021446f533b58547e3f13b1a33b8913debd245f33c19fb0d56cba0a3e969) |
| 5 | `12322883` | `FundsWithdrawn` (`PaidOut`) | `#1` | `0.001 ETH` | `51,187` | [`0x9b03fb2e9f2fad6b2dbc48efda53cc4e2939384e34b6c0e5072016bf6537f4ae`](https://sepolia.etherscan.io/tx/0x9b03fb2e9f2fad6b2dbc48efda53cc4e2939384e34b6c0e5072016bf6537f4ae) |
| 6 | `12322888` | `RewardClaimed` + `RewardsMinted` | `#1` | `0.1 CFR` | `585,024` | [`0xcdc6f55a18e7a814512a47c3abc7bd4311134da6b967d41ee8d58d69a050dd62`](https://sepolia.etherscan.io/tx/0xcdc6f55a18e7a814512a47c3abc7bd4311134da6b967d41ee8d58d69a050dd62) |
| 7 | `12322900` | `CampaignCreated` | `#2` | ціль `0.005 ETH` | `775,048` | [`0x16e48dd315ec3044f3b25b6f57d3d93094af9bac9145413f641f08847e42dd47`](https://sepolia.etherscan.io/tx/0x16e48dd315ec3044f3b25b6f57d3d93094af9bac9145413f641f08847e42dd47) |
| 8 | `12322902` | `ContributionReceived` | `#2` | `0.0005 ETH` | `153,545` | [`0x89d0ce020f3e01df794abb96e8069958a1385abc9d3e97c3e975ff4bfbc43909`](https://sepolia.etherscan.io/tx/0x89d0ce020f3e01df794abb96e8069958a1385abc9d3e97c3e975ff4bfbc43909) |
| 9 | `12322933` | `CampaignFinalized` (`Failed`) | `#2` | `0.0005 / 0.005 ETH` | `216,235` | [`0x5a29c63303dc7272743d60a62c00a76ea42d64244fa6768b571649c176c155cf`](https://sepolia.etherscan.io/tx/0x5a29c63303dc7272743d60a62c00a76ea42d64244fa6768b571649c176c155cf) |
| 10 | `12322936` | `RefundClaimed` | `#2` | `0.0005 ETH` | `49,002` | [`0xcc3bd0ba5a97e9908ec75f656192bca190002bb7d67e2a86e61f813fba344c25`](https://sepolia.etherscan.io/tx/0xcc3bd0ba5a97e9908ec75f656192bca190002bb7d67e2a86e61f813fba344c25) |
