import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";

const ONE_HOUR = 3600n;
const REWARD_RATE = 100n;
const CREATOR_CID = "bafkreie7q3wendb4r253m6l2m2n3x2z4q7q2r6a4f3b5c7d9e1f2a3b4c5";
const CAMPAIGN_CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";

describe("ReentrancyAttack Security Verification", function () {
  async function deployVulnerableFixture() {
    const [creator, victim, attackerOwner, outsider] = await ethers.getSigners();

    const VulnerableCrowdfunding = await ethers.getContractFactory("VulnerableCrowdfunding");
    const vulnerable = await VulnerableCrowdfunding.deploy();
    await vulnerable.waitForDeployment();

    const ReentrancyAttacker = await ethers.getContractFactory("ReentrancyAttacker");
    const attacker = await ReentrancyAttacker.connect(attackerOwner).deploy(
      await vulnerable.getAddress()
    );
    await attacker.waitForDeployment();

    return { vulnerable, attacker, creator, victim, attackerOwner, outsider };
  }

  async function deployProductionFixture() {
    const [admin, creator, victim, attackerOwner] = await ethers.getSigners();

    const CreatorRegistry = await ethers.getContractFactory("CreatorRegistry");
    const registry = await CreatorRegistry.deploy(admin.address);
    await registry.waitForDeployment();

    const RewardToken = await ethers.getContractFactory("RewardToken");
    const token = await RewardToken.deploy("CrowdFund Reward", "CFR", admin.address);
    await token.waitForDeployment();

    const Crowdfunding = await ethers.getContractFactory("Crowdfunding");
    const crowdfunding = await Crowdfunding.deploy(
      await registry.getAddress(),
      await token.getAddress(),
      REWARD_RATE,
      admin.address
    );
    await crowdfunding.waitForDeployment();

    const minterRole = await token.MINTER_ROLE();
    await token.connect(admin).grantRole(minterRole, await crowdfunding.getAddress());
    await registry.connect(admin).registerCreator(creator.address, "Creator", CREATOR_CID);

    const ReentrancyAttacker = await ethers.getContractFactory("ReentrancyAttacker");
    const attacker = await ReentrancyAttacker.connect(attackerOwner).deploy(
      await crowdfunding.getAddress()
    );
    await attacker.waitForDeployment();

    return { registry, token, crowdfunding, attacker, admin, creator, victim, attackerOwner };
  }

  it("CONFIRMS reentrancy exploit DRAINS VulnerableCrowdfunding (steals victim's 3 ETH)", async function () {
    const { vulnerable, attacker, creator, victim, attackerOwner } = await loadFixture(
      deployVulnerableFixture
    );

    const goal = ethers.parseEther("10");
    const deadline = BigInt(await time.latest()) + ONE_HOUR;
    await vulnerable.connect(creator).createCampaign(goal, deadline);

    const victimDeposit = ethers.parseEther("3");
    const attackerDeposit = ethers.parseEther("1");

    await vulnerable.connect(victim).contribute(1n, { value: victimDeposit });
    await attacker.connect(attackerOwner).depositToCampaign(1n, { value: attackerDeposit });

    const vulnerableAddr = await vulnerable.getAddress();
    const attackerAddr = await attacker.getAddress();

    expect(await ethers.provider.getBalance(vulnerableAddr)).to.equal(ethers.parseEther("4"));
    expect(await ethers.provider.getBalance(attackerAddr)).to.equal(0n);

    // Advance past deadline and finalize as Failed (4 ETH < 10 ETH goal)
    await time.increaseTo(deadline);
    await vulnerable.finalizeCampaign(1n);

    // Execute reentrancy exploit
    await attacker.connect(attackerOwner).attack(1n);

    // Attacker drained ALL 4 ETH (1 ETH own deposit + 3 ETH stolen from victim)
    expect(await ethers.provider.getBalance(attackerAddr)).to.equal(ethers.parseEther("4"));
    expect(await ethers.provider.getBalance(vulnerableAddr)).to.equal(0n);
    expect(await attacker.reentrancyCount()).to.equal(3n);

    // Victim can no longer recover their 3 ETH because the vulnerable contract is insolvent
    await expect(vulnerable.connect(victim).claimRefund(1n)).to.be.revertedWithCustomError(
      vulnerable,
      "EthTransferFailed"
    );

    // Attacker owner withdraws stolen funds
    const ownerBalanceBefore = await ethers.provider.getBalance(attackerOwner.address);
    const withdrawTx = await attacker.connect(attackerOwner).withdraw();
    const receipt = await withdrawTx.wait();
    const gasCost = receipt!.gasUsed * receipt!.gasPrice;
    const ownerBalanceAfter = await ethers.provider.getBalance(attackerOwner.address);

    expect(ownerBalanceAfter - ownerBalanceBefore).to.equal(ethers.parseEther("4") - gasCost);
    expect(await ethers.provider.getBalance(attackerAddr)).to.equal(0n);
  });

  it("CONFIRMS production Crowdfunding BLOCKS the exact same reentrancy attack and keeps victim funds safe", async function () {
    const { crowdfunding, attacker, creator, victim, attackerOwner } = await loadFixture(
      deployProductionFixture
    );

    const goal = ethers.parseEther("10");
    const deadline = BigInt(await time.latest()) + ONE_HOUR;
    await crowdfunding.connect(creator).createCampaign(goal, deadline, CAMPAIGN_CID);

    const victimDeposit = ethers.parseEther("3");
    const attackerDeposit = ethers.parseEther("1");

    await crowdfunding.connect(victim).contribute(1n, { value: victimDeposit });
    await attacker.connect(attackerOwner).depositToCampaign(1n, { value: attackerDeposit });

    const crowdfundingAddr = await crowdfunding.getAddress();
    const attackerAddr = await attacker.getAddress();

    expect(await ethers.provider.getBalance(crowdfundingAddr)).to.equal(ethers.parseEther("4"));
    expect(await ethers.provider.getBalance(attackerAddr)).to.equal(0n);

    // Advance past deadline and finalize as Failed (4 ETH < 10 ETH goal)
    await time.increaseTo(deadline);
    await crowdfunding.finalizeCampaign(1n);

    // Reentrancy attack MUST revert (CEI zeroed balance + ReentrancyGuard reverts inside receive(),
    // causing the low-level ETH transfer to return false and bubble EthTransferFailed)
    await expect(attacker.connect(attackerOwner).attack(1n))
      .to.be.revertedWithCustomError(crowdfunding, "EthTransferFailed")
      .withArgs(attackerAddr, attackerDeposit);

    // Production Crowdfunding still holds the full 4 ETH untouched
    expect(await ethers.provider.getBalance(crowdfundingAddr)).to.equal(ethers.parseEther("4"));
    expect(await ethers.provider.getBalance(attackerAddr)).to.equal(0n);

    // Victim can still safely pull their full 3 ETH refund
    const victimBalanceBefore = await ethers.provider.getBalance(victim.address);
    const refundTx = await crowdfunding.connect(victim).claimRefund(1n);
    const receipt = await refundTx.wait();
    const gasCost = receipt!.gasUsed * receipt!.gasPrice;
    const victimBalanceAfter = await ethers.provider.getBalance(victim.address);

    await expect(refundTx)
      .to.emit(crowdfunding, "RefundClaimed")
      .withArgs(1n, victim.address, victimDeposit);
    expect(victimBalanceAfter - victimBalanceBefore).to.equal(victimDeposit - gasCost);
    expect(await ethers.provider.getBalance(crowdfundingAddr)).to.equal(attackerDeposit);
  });
});
