# Аналіз безпеки, демонстрація атаки та оптимізація газу — CrowdFund dApp

> Цей документ заповнюється фактичними вимірами та результатами перевірок під час етапу **PZ2-03**. Жодні метрики не вигадуються наперед.

## 1. Архітектурні заходи безпеки
1. **Checks-Effects-Interactions (CEI):** у функціях `withdrawFunds`, `claimRefund`, `claimReward` усі перевірки та оновлення стану (зміна статусу на `PaidOut`, обнулення `contributions[id][msg.sender]`, встановлення `rewardClaimed[id][msg.sender] = true`) виконуються строго **до** зовнішніх викликів (`call` або `rewardToken.mint`).
2. **Pull Payments:** отримувачі коштів (автор і вкладники) самі забирають належні їм кошти окремими транзакціями; жодна функція не здійснює розсилку ETH/токенів у циклі.
3. **Захист від повторного входу:** OpenZeppelin `ReentrancyGuard` (`nonReentrant`) на всіх функціях із зовнішніми викликами.
4. **Контроль доступу:** OpenZeppelin `AccessControl` (`DEFAULT_ADMIN_ROLE`, `CREATOR_ROLE`, `PAUSER_ROLE`, `MINTER_ROLE`) + перевірка активності автора через `ICreatorRegistry`.
5. **Аварійна зупинка:** OpenZeppelin `Pausable` (`whenNotPaused`) на критичних функціях усіх трьох контрактів.
6. **Ізоляція вразливого коду:** демонстраційний контракт `contracts/test/VulnerableCrowdfunding.sol` та атакувальник `contracts/test/ReentrancyAttacker.sol` ізольовані у каталозі `contracts/test/` і виключені зі скрипту розгортання `scripts/deploy.ts`.

## 2. Демонстрація атаки Reentrancy (буде доповнено фактичними результатами тестів у PZ2-03)
- Вразливий контракт: `contracts/test/VulnerableCrowdfunding.sol`
- Контракт-атакувальник: `contracts/test/ReentrancyAttacker.sol`
- Автоматичний тест: `test/ReentrancyAttack.test.ts`

## 3. Результати статичного аналізу Slither
*(Буде заповнено після фактичного запуску Slither у PZ2-03 із розбором кожного зауваження.)*

## 4. Оптимізація газу («до і після»)
*(Буде заповнено реальними результатами бенчмарку `hardhat-gas-reporter` у PZ2-03 для оптимізацій пакування структур зберігання та кешування storage-читань / `calldata`.)*
