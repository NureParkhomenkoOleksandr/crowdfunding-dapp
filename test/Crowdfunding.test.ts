import { expect } from "chai";
import { ethers } from "hardhat";
import {
  impersonateAccount,
  loadFixture,
  setBalance,
  stopImpersonatingAccount,
  time,
} from "@nomicfoundation/hardhat-network-helpers";

const REWARD_RATE = 100n;
const ONE_HOUR = 3600n;
const ONE_DAY = 86400n;
const MAX_UINT96 = (1n << 96n) - 1n;

const CAMPAIGN_CID_1 = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const CAMPAIGN_CID_2 = "bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e";
const CAMPAIGN_CID_3 = "bafkreicysg23kiwv34eg2d7qweipxwosdo2py4ldv42nbauguluen5v6am";
const CREATOR_CID = "bafkreie7q3wendb4r253m6l2m2n3x2z4q7q2r6a4f3b5c7d9e1f2a3b4c5";

const CampaignState = {
  Active: 0n,
  Successful: 1n,
  Failed: 2n,
  PaidOut: 3n,
} as const;

describe("Crowdfunding", function () {
  async function deployCrowdfundingFixture() {
    const [admin, creator1, creator2, backer1, backer2, backer3, pauser, outsider] =
      await ethers.getSigners();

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

    await registry.connect(admin).registerCreator(creator1.address, "Creator One", CREATOR_CID);
    await registry.connect(admin).registerCreator(creator2.address, "Creator Two", CREATOR_CID);

    return {
      registry,
      token,
      crowdfunding,
      admin,
      creator1,
      creator2,
      backer1,
      backer2,
      backer3,
      pauser,
      outsider,
    };
  }

  async function futureDeadline(offsetSeconds: bigint = ONE_DAY): Promise<bigint> {
    const latest = BigInt(await time.latest());
    return latest + offsetSeconds;
  }

  describe("Deployment & Constructor", function () {
    it("reverts on zero addresses for registry, token, or admin, and on zero rewardRate", async function () {
      const { registry, token, admin } = await loadFixture(deployCrowdfundingFixture);
      const Crowdfunding = await ethers.getContractFactory("Crowdfunding");
      const registryAddr = await registry.getAddress();
      const tokenAddr = await token.getAddress();

      await expect(
        Crowdfunding.deploy(ethers.ZeroAddress, tokenAddr, REWARD_RATE, admin.address)
      ).to.be.revertedWithCustomError(Crowdfunding, "ZeroAddress");

      await expect(
        Crowdfunding.deploy(registryAddr, ethers.ZeroAddress, REWARD_RATE, admin.address)
      ).to.be.revertedWithCustomError(Crowdfunding, "ZeroAddress");

      await expect(
        Crowdfunding.deploy(registryAddr, tokenAddr, REWARD_RATE, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(Crowdfunding, "ZeroAddress");

      await expect(
        Crowdfunding.deploy(registryAddr, tokenAddr, 0n, admin.address)
      ).to.be.revertedWithCustomError(Crowdfunding, "InvalidRewardRate");
    });

    it("initializes immutable references, rewardRate, roles, and campaignCount", async function () {
      const { registry, token, crowdfunding, admin } = await loadFixture(
        deployCrowdfundingFixture
      );

      expect(await crowdfunding.creatorRegistry()).to.equal(await registry.getAddress());
      expect(await crowdfunding.rewardToken()).to.equal(await token.getAddress());
      expect(await crowdfunding.rewardRate()).to.equal(REWARD_RATE);
      expect(await crowdfunding.campaignCount()).to.equal(0n);
      expect(await crowdfunding.MAX_PAGE_SIZE()).to.equal(50n);

      const defaultAdminRole = await crowdfunding.DEFAULT_ADMIN_ROLE();
      const pauserRole = await crowdfunding.PAUSER_ROLE();
      expect(await crowdfunding.hasRole(defaultAdminRole, admin.address)).to.equal(true);
      expect(await crowdfunding.hasRole(pauserRole, admin.address)).to.equal(true);
    });
  });

  describe("createCampaign", function () {
    it("allows an active creator to create a campaign with IPFS CID and emits CampaignCreated", async function () {
      const { crowdfunding, creator1 } = await loadFixture(deployCrowdfundingFixture);
      const goal = ethers.parseEther("5");
      const deadline = await futureDeadline(ONE_DAY);

      await expect(crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1))
        .to.emit(crowdfunding, "CampaignCreated")
        .withArgs(1n, creator1.address, goal, deadline, CAMPAIGN_CID_1);

      expect(await crowdfunding.campaignCount()).to.equal(1n);

      const campaign = await crowdfunding.getCampaign(1n);
      expect(campaign.id).to.equal(1n);
      expect(campaign.creator).to.equal(creator1.address);
      expect(campaign.goal).to.equal(goal);
      expect(campaign.deadline).to.equal(deadline);
      expect(campaign.totalRaised).to.equal(0n);
      expect(campaign.contributorCount).to.equal(0n);
      expect(campaign.state).to.equal(CampaignState.Active);
      expect(campaign.metadataCid).to.equal(CAMPAIGN_CID_1);
    });

    it("reverts with NotActiveCreator for unregistered or deactivated creators", async function () {
      const { registry, crowdfunding, admin, creator1, outsider } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("2");
      const deadline = await futureDeadline(ONE_DAY);

      await expect(crowdfunding.connect(outsider).createCampaign(goal, deadline, CAMPAIGN_CID_1))
        .to.be.revertedWithCustomError(crowdfunding, "NotActiveCreator")
        .withArgs(outsider.address);

      await registry.connect(admin).setCreatorStatus(creator1.address, false);

      await expect(crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1))
        .to.be.revertedWithCustomError(crowdfunding, "NotActiveCreator")
        .withArgs(creator1.address);
    });

    it("reverts on InvalidGoal, InvalidDeadline (now or past), and EmptyMetadataCid", async function () {
      const { crowdfunding, creator1 } = await loadFixture(deployCrowdfundingFixture);
      const latest = BigInt(await time.latest());
      const validDeadline = latest + ONE_DAY;

      await expect(
        crowdfunding.connect(creator1).createCampaign(0n, validDeadline, CAMPAIGN_CID_1)
      ).to.be.revertedWithCustomError(crowdfunding, "InvalidGoal");

      // Past deadline
      const pastDeadline = latest - 10n;
      await expect(
        crowdfunding
          .connect(creator1)
          .createCampaign(ethers.parseEther("1"), pastDeadline, CAMPAIGN_CID_1)
      ).to.be.revertedWithCustomError(crowdfunding, "InvalidDeadline");

      // Exact block.timestamp deadline (deadline == now)
      const exactNow = latest + 10n;
      await time.setNextBlockTimestamp(exactNow);
      await expect(
        crowdfunding
          .connect(creator1)
          .createCampaign(ethers.parseEther("1"), exactNow, CAMPAIGN_CID_1)
      )
        .to.be.revertedWithCustomError(crowdfunding, "InvalidDeadline")
        .withArgs(exactNow, exactNow);

      // Empty metadata CID
      await expect(
        crowdfunding.connect(creator1).createCampaign(ethers.parseEther("1"), validDeadline, "")
      ).to.be.revertedWithCustomError(crowdfunding, "EmptyMetadataCid");
    });
  });

  describe("contribute", function () {
    it("records single and repeat contributions per backer, tracks unique contributorCount, and emits ContributionReceived", async function () {
      const { crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("5");
      const deadline = await futureDeadline(ONE_DAY);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);

      const firstAmount = ethers.parseEther("1");
      const secondAmount = ethers.parseEther("0.5");
      const backer2Amount = ethers.parseEther("2");

      await expect(crowdfunding.connect(backer1).contribute(1n, { value: firstAmount }))
        .to.emit(crowdfunding, "ContributionReceived")
        .withArgs(1n, backer1.address, firstAmount, firstAmount);

      // Repeat contribution from backer1 must NOT increment contributorCount
      await expect(crowdfunding.connect(backer1).contribute(1n, { value: secondAmount }))
        .to.emit(crowdfunding, "ContributionReceived")
        .withArgs(1n, backer1.address, secondAmount, firstAmount + secondAmount);

      // Distinct backer2 increments contributorCount to 2
      await expect(crowdfunding.connect(backer2).contribute(1n, { value: backer2Amount }))
        .to.emit(crowdfunding, "ContributionReceived")
        .withArgs(1n, backer2.address, backer2Amount, firstAmount + secondAmount + backer2Amount);

      const campaign = await crowdfunding.getCampaign(1n);
      expect(campaign.totalRaised).to.equal(ethers.parseEther("3.5"));
      expect(campaign.contributorCount).to.equal(2n);
      expect(await crowdfunding.getContribution(1n, backer1.address)).to.equal(
        ethers.parseEther("1.5")
      );
      expect(await crowdfunding.getContribution(1n, backer2.address)).to.equal(backer2Amount);
    });

    it("enforces exact deadline boundaries: succeeds at deadline - 1 and reverts at exact deadline and after", async function () {
      const { crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("5"), deadline, CAMPAIGN_CID_1);

      // Exact boundary: block.timestamp == deadline - 1 MUST succeed
      await time.setNextBlockTimestamp(deadline - 1n);
      await expect(
        crowdfunding.connect(backer1).contribute(1n, { value: ethers.parseEther("1") })
      ).to.emit(crowdfunding, "ContributionReceived");

      // Exact boundary: block.timestamp == deadline MUST revert
      await time.setNextBlockTimestamp(deadline);
      await expect(
        crowdfunding.connect(backer2).contribute(1n, { value: ethers.parseEther("1") })
      )
        .to.be.revertedWithCustomError(crowdfunding, "CampaignDeadlinePassed")
        .withArgs(1n, deadline);

      // After deadline: block.timestamp == deadline + 60 MUST revert
      await time.increaseTo(deadline + 60n);
      await expect(
        crowdfunding.connect(backer2).contribute(1n, { value: ethers.parseEther("1") })
      )
        .to.be.revertedWithCustomError(crowdfunding, "CampaignDeadlinePassed")
        .withArgs(1n, deadline);
    });

    it("reverts on CampaignNotFound (0 and out-of-range), ZeroContribution, and InvalidCampaignState", async function () {
      const { crowdfunding, creator1, backer1 } = await loadFixture(deployCrowdfundingFixture);
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("2"), deadline, CAMPAIGN_CID_1);

      await expect(
        crowdfunding.connect(backer1).contribute(0n, { value: ethers.parseEther("1") })
      )
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);

      await expect(
        crowdfunding.connect(backer1).contribute(99n, { value: ethers.parseEther("1") })
      )
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(99n);

      await expect(
        crowdfunding.connect(backer1).contribute(1n, { value: 0n })
      ).to.be.revertedWithCustomError(crowdfunding, "ZeroContribution");

      // Finalize campaign -> Failed, then contributing reverts with InvalidCampaignState
      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);

      await expect(
        crowdfunding.connect(backer1).contribute(1n, { value: ethers.parseEther("1") })
      )
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Active, CampaignState.Failed);
    });

    it("reverts with AmountExceedsLimit when single contribution or cumulative total exceeds uint96 max", async function () {
      const { crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const deadline = await futureDeadline(ONE_DAY);
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("1"), deadline, CAMPAIGN_CID_1);

      const gasBuffer = ethers.parseEther("10");
      await setBalance(backer1.address, MAX_UINT96 + gasBuffer + 10n);
      await setBalance(backer2.address, ethers.parseEther("10"));

      // Single msg.value > type(uint96).max
      const tooLargeSingle = MAX_UINT96 + 1n;
      await expect(
        crowdfunding.connect(backer1).contribute(1n, { value: tooLargeSingle })
      )
        .to.be.revertedWithCustomError(crowdfunding, "AmountExceedsLimit")
        .withArgs(tooLargeSingle);

      // Contribute exact type(uint96).max -> succeeds
      await crowdfunding.connect(backer1).contribute(1n, { value: MAX_UINT96 });

      // Additional 1 wei pushes cumulative totalRaised past uint96 max -> reverts
      await expect(crowdfunding.connect(backer2).contribute(1n, { value: 1n }))
        .to.be.revertedWithCustomError(crowdfunding, "AmountExceedsLimit")
        .withArgs(MAX_UINT96 + 1n);
    });
  });

  describe("finalizeCampaign", function () {
    it("transitions Active -> Successful at exact deadline when totalRaised == goal and after deadline when totalRaised > goal", async function () {
      const { crowdfunding, creator1, backer1 } = await loadFixture(deployCrowdfundingFixture);
      const goal = ethers.parseEther("3");

      // Campaign 1: exact goal match finalized at exact deadline
      const deadline1 = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline1, CAMPAIGN_CID_1);
      await crowdfunding.connect(backer1).contribute(1n, { value: goal });

      await time.setNextBlockTimestamp(deadline1);
      await expect(crowdfunding.finalizeCampaign(1n))
        .to.emit(crowdfunding, "CampaignFinalized")
        .withArgs(1n, CampaignState.Successful, goal, goal);
      expect((await crowdfunding.getCampaign(1n)).state).to.equal(CampaignState.Successful);

      // Campaign 2: overfunded finalized after deadline
      const deadline2 = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline2, CAMPAIGN_CID_2);
      const overfunded = ethers.parseEther("4.5");
      await crowdfunding.connect(backer1).contribute(2n, { value: overfunded });

      await time.increaseTo(deadline2 + 120n);
      await expect(crowdfunding.finalizeCampaign(2n))
        .to.emit(crowdfunding, "CampaignFinalized")
        .withArgs(2n, CampaignState.Successful, overfunded, goal);
      expect((await crowdfunding.getCampaign(2n)).state).to.equal(CampaignState.Successful);
    });

    it("transitions Active -> Failed when totalRaised is 0 or goal - 1 wei", async function () {
      const { crowdfunding, creator1, backer1 } = await loadFixture(deployCrowdfundingFixture);
      const goal = ethers.parseEther("2");

      // Campaign 1: 0 raised
      const deadline1 = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline1, CAMPAIGN_CID_1);

      // Campaign 2: goal - 1 wei raised
      const deadline2 = deadline1;
      await crowdfunding.connect(creator1).createCampaign(goal, deadline2, CAMPAIGN_CID_2);
      await crowdfunding.connect(backer1).contribute(2n, { value: goal - 1n });

      await time.increaseTo(deadline1);

      await expect(crowdfunding.finalizeCampaign(1n))
        .to.emit(crowdfunding, "CampaignFinalized")
        .withArgs(1n, CampaignState.Failed, 0n, goal);
      expect((await crowdfunding.getCampaign(1n)).state).to.equal(CampaignState.Failed);

      await expect(crowdfunding.finalizeCampaign(2n))
        .to.emit(crowdfunding, "CampaignFinalized")
        .withArgs(2n, CampaignState.Failed, goal - 1n, goal);
      expect((await crowdfunding.getCampaign(2n)).state).to.equal(CampaignState.Failed);
    });

    it("reverts on CampaignNotFound, CampaignStillActive (deadline - 1), and double finalization", async function () {
      const { crowdfunding, creator1 } = await loadFixture(deployCrowdfundingFixture);
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("1"), deadline, CAMPAIGN_CID_1);

      await expect(crowdfunding.finalizeCampaign(0n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);

      await expect(crowdfunding.finalizeCampaign(2n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(2n);

      // 1 second before deadline -> CampaignStillActive
      await time.setNextBlockTimestamp(deadline - 1n);
      await expect(crowdfunding.finalizeCampaign(1n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignStillActive")
        .withArgs(1n, deadline);

      // Finalize after deadline -> Failed
      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);

      // Double finalize -> InvalidCampaignState
      await expect(crowdfunding.finalizeCampaign(1n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Active, CampaignState.Failed);
    });
  });

  describe("withdrawFunds (Pull Payment)", function () {
    it("allows creator to withdraw full raised ETH, transitions to PaidOut, and updates ETH balances exactly", async function () {
      const { crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("3");
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);

      await crowdfunding.connect(backer1).contribute(1n, { value: ethers.parseEther("2") });
      await crowdfunding.connect(backer2).contribute(1n, { value: ethers.parseEther("1.5") });
      const totalRaised = ethers.parseEther("3.5");

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);

      const contractAddress = await crowdfunding.getAddress();
      const contractBalanceBefore = await ethers.provider.getBalance(contractAddress);
      const creatorBalanceBefore = await ethers.provider.getBalance(creator1.address);

      const tx = await crowdfunding.connect(creator1).withdrawFunds(1n);
      const receipt = await tx.wait();
      const gasCost = receipt!.gasUsed * receipt!.gasPrice;

      await expect(tx)
        .to.emit(crowdfunding, "FundsWithdrawn")
        .withArgs(1n, creator1.address, totalRaised);

      const contractBalanceAfter = await ethers.provider.getBalance(contractAddress);
      const creatorBalanceAfter = await ethers.provider.getBalance(creator1.address);

      expect((await crowdfunding.getCampaign(1n)).state).to.equal(CampaignState.PaidOut);
      expect(contractBalanceBefore - contractBalanceAfter).to.equal(totalRaised);
      expect(creatorBalanceAfter - creatorBalanceBefore).to.equal(totalRaised - gasCost);
    });

    it("reverts on CampaignNotFound, NotCampaignCreator, and InvalidCampaignState (Active, Failed, PaidOut)", async function () {
      const { crowdfunding, creator1, creator2, backer1 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("2");
      const deadline = await futureDeadline(ONE_HOUR);

      // Campaign 1 will succeed; Campaign 2 will fail
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_2);
      await crowdfunding.connect(backer1).contribute(1n, { value: goal });

      // CampaignNotFound (0 and out-of-range)
      await expect(crowdfunding.connect(creator1).withdrawFunds(0n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);
      await expect(crowdfunding.connect(creator1).withdrawFunds(99n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(99n);

      // NotCampaignCreator
      await expect(crowdfunding.connect(creator2).withdrawFunds(1n))
        .to.be.revertedWithCustomError(crowdfunding, "NotCampaignCreator")
        .withArgs(1n, creator2.address);

      // InvalidCampaignState: Active
      await expect(crowdfunding.connect(creator1).withdrawFunds(1n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Successful, CampaignState.Active);

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);
      await crowdfunding.finalizeCampaign(2n);

      // InvalidCampaignState: Failed
      await expect(crowdfunding.connect(creator1).withdrawFunds(2n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(2n, CampaignState.Successful, CampaignState.Failed);

      // First withdrawal succeeds -> PaidOut
      await crowdfunding.connect(creator1).withdrawFunds(1n);

      // Double withdrawal -> InvalidCampaignState: PaidOut
      await expect(crowdfunding.connect(creator1).withdrawFunds(1n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Successful, CampaignState.PaidOut);
    });

    it("reverts with EthTransferFailed when creator contract rejects ETH transfers", async function () {
      const { registry, token, crowdfunding, admin, backer1 } = await loadFixture(
        deployCrowdfundingFixture
      );

      // RewardToken has no receive() or fallback(), so any ETH transfer to it fails
      const rejectingReceiver = await token.getAddress();
      await registry
        .connect(admin)
        .registerCreator(rejectingReceiver, "Non-Payable Contract", CREATOR_CID);

      await impersonateAccount(rejectingReceiver);
      await setBalance(rejectingReceiver, ethers.parseEther("2"));
      const rejectingSigner = await ethers.getSigner(rejectingReceiver);

      try {
        const goal = ethers.parseEther("1");
        const deadline = await futureDeadline(ONE_HOUR);
        await crowdfunding
          .connect(rejectingSigner)
          .createCampaign(goal, deadline, CAMPAIGN_CID_1);
        await crowdfunding.connect(backer1).contribute(1n, { value: goal });

        await time.increaseTo(deadline);
        await crowdfunding.finalizeCampaign(1n);

        await expect(crowdfunding.connect(rejectingSigner).withdrawFunds(1n))
          .to.be.revertedWithCustomError(crowdfunding, "EthTransferFailed")
          .withArgs(rejectingReceiver, goal);

        // State remains Successful due to atomic revert
        expect((await crowdfunding.getCampaign(1n)).state).to.equal(CampaignState.Successful);
      } finally {
        await stopImpersonatingAccount(rejectingReceiver);
      }
    });
  });

  describe("claimRefund (Pull Payment)", function () {
    it("allows multiple backers to independently pull their exact refunds on a failed campaign", async function () {
      const { crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("10");
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);

      const amount1 = ethers.parseEther("2");
      const amount2 = ethers.parseEther("3");
      await crowdfunding.connect(backer1).contribute(1n, { value: amount1 });
      await crowdfunding.connect(backer2).contribute(1n, { value: amount2 });

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);

      const contractAddress = await crowdfunding.getAddress();
      const b1Before = await ethers.provider.getBalance(backer1.address);
      const tx1 = await crowdfunding.connect(backer1).claimRefund(1n);
      const r1 = await tx1.wait();
      const gas1 = r1!.gasUsed * r1!.gasPrice;

      await expect(tx1).to.emit(crowdfunding, "RefundClaimed").withArgs(1n, backer1.address, amount1);
      expect(await crowdfunding.getContribution(1n, backer1.address)).to.equal(0n);
      expect((await ethers.provider.getBalance(backer1.address)) - b1Before).to.equal(
        amount1 - gas1
      );

      const b2Before = await ethers.provider.getBalance(backer2.address);
      const tx2 = await crowdfunding.connect(backer2).claimRefund(1n);
      const r2 = await tx2.wait();
      const gas2 = r2!.gasUsed * r2!.gasPrice;

      await expect(tx2).to.emit(crowdfunding, "RefundClaimed").withArgs(1n, backer2.address, amount2);
      expect(await crowdfunding.getContribution(1n, backer2.address)).to.equal(0n);
      expect((await ethers.provider.getBalance(backer2.address)) - b2Before).to.equal(
        amount2 - gas2
      );

      expect(await ethers.provider.getBalance(contractAddress)).to.equal(0n);
    });

    it("reverts on CampaignNotFound, InvalidCampaignState (Active, Successful, PaidOut), and NothingToRefund (non-backer or double refund)", async function () {
      const { crowdfunding, creator1, backer1, outsider } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("2");
      const deadline = await futureDeadline(ONE_HOUR);

      // Campaign 1: Failed; Campaign 2: Successful -> PaidOut
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_2);

      await crowdfunding.connect(backer1).contribute(1n, { value: ethers.parseEther("1") });
      await crowdfunding.connect(backer1).contribute(2n, { value: goal });

      // CampaignNotFound (0 and out-of-range)
      await expect(crowdfunding.connect(backer1).claimRefund(0n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);
      await expect(crowdfunding.connect(backer1).claimRefund(99n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(99n);

      // Active state
      await expect(crowdfunding.connect(backer1).claimRefund(1n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Failed, CampaignState.Active);

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);
      await crowdfunding.finalizeCampaign(2n);

      // Successful state
      await expect(crowdfunding.connect(backer1).claimRefund(2n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(2n, CampaignState.Failed, CampaignState.Successful);

      // PaidOut state
      await crowdfunding.connect(creator1).withdrawFunds(2n);
      await expect(crowdfunding.connect(backer1).claimRefund(2n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(2n, CampaignState.Failed, CampaignState.PaidOut);

      // Non-backer on failed campaign -> NothingToRefund
      await expect(crowdfunding.connect(outsider).claimRefund(1n))
        .to.be.revertedWithCustomError(crowdfunding, "NothingToRefund")
        .withArgs(1n, outsider.address);

      // First refund succeeds, second refund -> NothingToRefund
      await crowdfunding.connect(backer1).claimRefund(1n);
      await expect(crowdfunding.connect(backer1).claimRefund(1n))
        .to.be.revertedWithCustomError(crowdfunding, "NothingToRefund")
        .withArgs(1n, backer1.address);
    });

    it("reverts with EthTransferFailed when backer contract rejects ETH refund", async function () {
      const { token, crowdfunding, creator1 } = await loadFixture(deployCrowdfundingFixture);
      const goal = ethers.parseEther("5");
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);

      const rejectingBacker = await token.getAddress();
      const amount = ethers.parseEther("1");
      await impersonateAccount(rejectingBacker);
      await setBalance(rejectingBacker, ethers.parseEther("3"));
      const rejectingSigner = await ethers.getSigner(rejectingBacker);

      try {
        await crowdfunding.connect(rejectingSigner).contribute(1n, { value: amount });
        await time.increaseTo(deadline);
        await crowdfunding.finalizeCampaign(1n);

        await expect(crowdfunding.connect(rejectingSigner).claimRefund(1n))
          .to.be.revertedWithCustomError(crowdfunding, "EthTransferFailed")
          .withArgs(rejectingBacker, amount);

        // Contribution preserved due to atomic revert
        expect(await crowdfunding.getContribution(1n, rejectingBacker)).to.equal(amount);
      } finally {
        await stopImpersonatingAccount(rejectingBacker);
      }
    });
  });

  describe("claimReward (ERC-20 Minting)", function () {
    it("mints contribution * rewardRate CFR in both Successful and PaidOut states and emits RewardClaimed & RewardsMinted", async function () {
      const { token, crowdfunding, creator1, backer1, backer2 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("3");
      const deadline = await futureDeadline(ONE_HOUR);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);

      const c1 = ethers.parseEther("1");
      const c2 = ethers.parseEther("2.5");
      await crowdfunding.connect(backer1).contribute(1n, { value: c1 });
      await crowdfunding.connect(backer2).contribute(1n, { value: c2 });

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);

      // Backer 1 claims while campaign is Successful
      const expectedReward1 = c1 * REWARD_RATE;
      await expect(crowdfunding.connect(backer1).claimReward(1n))
        .to.emit(crowdfunding, "RewardClaimed")
        .withArgs(1n, backer1.address, expectedReward1)
        .and.to.emit(token, "RewardsMinted")
        .withArgs(backer1.address, expectedReward1);

      expect(await token.balanceOf(backer1.address)).to.equal(expectedReward1);
      expect(await crowdfunding.hasClaimedReward(1n, backer1.address)).to.equal(true);
      expect(await crowdfunding.hasClaimedReward(1n, backer2.address)).to.equal(false);

      // Creator withdraws -> campaign moves to PaidOut
      await crowdfunding.connect(creator1).withdrawFunds(1n);

      // Backer 2 claims while campaign is PaidOut
      const expectedReward2 = c2 * REWARD_RATE;
      await expect(crowdfunding.connect(backer2).claimReward(1n))
        .to.emit(crowdfunding, "RewardClaimed")
        .withArgs(1n, backer2.address, expectedReward2)
        .and.to.emit(token, "RewardsMinted")
        .withArgs(backer2.address, expectedReward2);

      expect(await token.balanceOf(backer2.address)).to.equal(expectedReward2);
      expect(await crowdfunding.hasClaimedReward(1n, backer2.address)).to.equal(true);
    });

    it("reverts on CampaignNotFound, InvalidCampaignState (Active, Failed), NoContribution, and RewardAlreadyClaimed", async function () {
      const { crowdfunding, creator1, backer1, outsider } = await loadFixture(
        deployCrowdfundingFixture
      );
      const goal = ethers.parseEther("2");
      const deadline = await futureDeadline(ONE_HOUR);

      // Campaign 1: Successful; Campaign 2: Failed
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_2);
      await crowdfunding.connect(backer1).contribute(1n, { value: goal });
      await crowdfunding.connect(backer1).contribute(2n, { value: ethers.parseEther("0.5") });

      // CampaignNotFound
      await expect(crowdfunding.connect(backer1).claimReward(0n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);
      await expect(crowdfunding.connect(backer1).claimReward(99n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(99n);

      // Active state
      await expect(crowdfunding.connect(backer1).claimReward(1n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(1n, CampaignState.Successful, CampaignState.Active);

      await time.increaseTo(deadline);
      await crowdfunding.finalizeCampaign(1n);
      await crowdfunding.finalizeCampaign(2n);

      // Failed state
      await expect(crowdfunding.connect(backer1).claimReward(2n))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidCampaignState")
        .withArgs(2n, CampaignState.Successful, CampaignState.Failed);

      // Non-backer on successful campaign -> NoContribution
      await expect(crowdfunding.connect(outsider).claimReward(1n))
        .to.be.revertedWithCustomError(crowdfunding, "NoContribution")
        .withArgs(1n, outsider.address);

      // First claim succeeds, second claim -> RewardAlreadyClaimed
      await crowdfunding.connect(backer1).claimReward(1n);
      await expect(crowdfunding.connect(backer1).claimReward(1n))
        .to.be.revertedWithCustomError(crowdfunding, "RewardAlreadyClaimed")
        .withArgs(1n, backer1.address);
    });
  });

  describe("Views & Pagination", function () {
    it("reverts getCampaign on invalid campaign IDs (0 and > campaignCount)", async function () {
      const { crowdfunding } = await loadFixture(deployCrowdfundingFixture);

      await expect(crowdfunding.getCampaign(0n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(0n);

      await expect(crowdfunding.getCampaign(1n))
        .to.be.revertedWithCustomError(crowdfunding, "CampaignNotFound")
        .withArgs(1n);
    });

    it("paginates campaigns accurately across pages, empty offsets, and rejects invalid limits", async function () {
      const { crowdfunding, creator1, creator2 } = await loadFixture(deployCrowdfundingFixture);

      // Empty contract
      const [emptyItems, emptyTotal] = await crowdfunding.getCampaigns(0, 10);
      expect(emptyItems.length).to.equal(0);
      expect(emptyTotal).to.equal(0n);

      const deadline = await futureDeadline(ONE_DAY);
      const goal = ethers.parseEther("1");
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_1);
      await crowdfunding.connect(creator2).createCampaign(goal, deadline, CAMPAIGN_CID_2);
      await crowdfunding.connect(creator1).createCampaign(goal, deadline, CAMPAIGN_CID_3);

      // offset=0, limit=2 -> IDs 1, 2
      const [page1, total1] = await crowdfunding.getCampaigns(0, 2);
      expect(total1).to.equal(3n);
      expect(page1.map((c) => c.id)).to.deep.equal([1n, 2n]);

      // offset=2, limit=2 -> ID 3 (remaining < limit)
      const [page2, total2] = await crowdfunding.getCampaigns(2, 2);
      expect(total2).to.equal(3n);
      expect(page2.map((c) => c.id)).to.deep.equal([3n]);

      // offset >= total -> empty slice
      const [pageAtEnd, totalAtEnd] = await crowdfunding.getCampaigns(3, 2);
      expect(pageAtEnd.length).to.equal(0);
      expect(totalAtEnd).to.equal(3n);

      const [pagePastEnd, totalPastEnd] = await crowdfunding.getCampaigns(10, 2);
      expect(pagePastEnd.length).to.equal(0);
      expect(totalPastEnd).to.equal(3n);

      // Invalid pagination limits: 0 and 51
      await expect(crowdfunding.getCampaigns(0, 0))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidPaginationLimit")
        .withArgs(0);

      await expect(crowdfunding.getCampaigns(0, 51))
        .to.be.revertedWithCustomError(crowdfunding, "InvalidPaginationLimit")
        .withArgs(51);
    });
  });

  describe("Emergency Pause / Unpause", function () {
    it("enforces PAUSER_ROLE on pause/unpause, blocks all 6 critical write functions while paused, and resumes after unpause", async function () {
      const { crowdfunding, admin, creator1, backer1, pauser, outsider } = await loadFixture(
        deployCrowdfundingFixture
      );
      const pauserRole = await crowdfunding.PAUSER_ROLE();

      await expect(crowdfunding.connect(outsider).pause())
        .to.be.revertedWithCustomError(crowdfunding, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, pauserRole);

      await expect(crowdfunding.connect(outsider).unpause())
        .to.be.revertedWithCustomError(crowdfunding, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, pauserRole);

      // Prepare 3 campaigns in distinct states before pausing:
      // #1: Successful (ready for withdrawFunds & claimReward)
      // #2: Failed (ready for claimRefund)
      // #3: Active past deadline (ready for finalizeCampaign)
      // #4: Active before deadline (ready for contribute)
      const shortDeadline = await futureDeadline(ONE_HOUR);
      const longDeadline = await futureDeadline(ONE_DAY);
      const goal = ethers.parseEther("2");

      await crowdfunding.connect(creator1).createCampaign(goal, shortDeadline, CAMPAIGN_CID_1);
      await crowdfunding.connect(creator1).createCampaign(goal, shortDeadline, CAMPAIGN_CID_2);
      await crowdfunding.connect(creator1).createCampaign(goal, shortDeadline, CAMPAIGN_CID_3);
      await crowdfunding.connect(creator1).createCampaign(goal, longDeadline, CAMPAIGN_CID_1);

      await crowdfunding.connect(backer1).contribute(1n, { value: goal });
      await crowdfunding.connect(backer1).contribute(2n, { value: ethers.parseEther("0.5") });

      await time.increaseTo(shortDeadline);
      await crowdfunding.finalizeCampaign(1n); // Successful
      await crowdfunding.finalizeCampaign(2n); // Failed
      // #3 remains Active past deadline; #4 remains Active before longDeadline

      await crowdfunding.connect(admin).grantRole(pauserRole, pauser.address);
      await expect(crowdfunding.connect(pauser).pause())
        .to.emit(crowdfunding, "Paused")
        .withArgs(pauser.address);

      // All 6 write functions MUST revert with EnforcedPause
      await expect(
        crowdfunding.connect(creator1).createCampaign(goal, longDeadline, CAMPAIGN_CID_1)
      ).to.be.revertedWithCustomError(crowdfunding, "EnforcedPause");

      await expect(
        crowdfunding.connect(backer1).contribute(4n, { value: ethers.parseEther("1") })
      ).to.be.revertedWithCustomError(crowdfunding, "EnforcedPause");

      await expect(crowdfunding.finalizeCampaign(3n)).to.be.revertedWithCustomError(
        crowdfunding,
        "EnforcedPause"
      );

      await expect(crowdfunding.connect(creator1).withdrawFunds(1n)).to.be.revertedWithCustomError(
        crowdfunding,
        "EnforcedPause"
      );

      await expect(crowdfunding.connect(backer1).claimRefund(2n)).to.be.revertedWithCustomError(
        crowdfunding,
        "EnforcedPause"
      );

      await expect(crowdfunding.connect(backer1).claimReward(1n)).to.be.revertedWithCustomError(
        crowdfunding,
        "EnforcedPause"
      );

      // Unpause and verify all 6 operations resume cleanly
      await expect(crowdfunding.connect(pauser).unpause())
        .to.emit(crowdfunding, "Unpaused")
        .withArgs(pauser.address);

      await expect(
        crowdfunding.connect(creator1).createCampaign(goal, longDeadline, CAMPAIGN_CID_2)
      ).to.emit(crowdfunding, "CampaignCreated");
      await expect(
        crowdfunding.connect(backer1).contribute(4n, { value: ethers.parseEther("1") })
      ).to.emit(crowdfunding, "ContributionReceived");
      await expect(crowdfunding.finalizeCampaign(3n)).to.emit(crowdfunding, "CampaignFinalized");
      await expect(crowdfunding.connect(creator1).withdrawFunds(1n)).to.emit(
        crowdfunding,
        "FundsWithdrawn"
      );
      await expect(crowdfunding.connect(backer1).claimRefund(2n)).to.emit(
        crowdfunding,
        "RefundClaimed"
      );
      await expect(crowdfunding.connect(backer1).claimReward(1n)).to.emit(
        crowdfunding,
        "RewardClaimed"
      );
    });
  });

  describe("Balance Invariants Across Mixed Campaign States", function () {
    it("maintains exact ETH balance conservation across Active, Successful, PaidOut, and Failed campaigns", async function () {
      const { crowdfunding, creator1, creator2, backer1, backer2, backer3 } = await loadFixture(
        deployCrowdfundingFixture
      );
      const contractAddress = await crowdfunding.getAddress();

      const shortDeadline = await futureDeadline(ONE_HOUR);
      const longDeadline = await futureDeadline(ONE_DAY);

      // #1: PaidOut (goal 2 ETH, raised 2.5 ETH -> withdrawn)
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("2"), shortDeadline, CAMPAIGN_CID_1);
      // #2: Successful but NOT yet withdrawn (goal 3 ETH, raised 3 ETH)
      await crowdfunding
        .connect(creator2)
        .createCampaign(ethers.parseEther("3"), shortDeadline, CAMPAIGN_CID_2);
      // #3: Failed (goal 10 ETH, backer1 = 1 ETH refunded, backer2 = 2 ETH still unclaimed)
      await crowdfunding
        .connect(creator1)
        .createCampaign(ethers.parseEther("10"), shortDeadline, CAMPAIGN_CID_3);
      // #4: Active (goal 5 ETH, backer3 = 1.25 ETH)
      await crowdfunding
        .connect(creator2)
        .createCampaign(ethers.parseEther("5"), longDeadline, CAMPAIGN_CID_1);

      await crowdfunding.connect(backer1).contribute(1n, { value: ethers.parseEther("1.5") });
      await crowdfunding.connect(backer2).contribute(1n, { value: ethers.parseEther("1") });
      await crowdfunding.connect(backer2).contribute(2n, { value: ethers.parseEther("3") });
      await crowdfunding.connect(backer1).contribute(3n, { value: ethers.parseEther("1") });
      await crowdfunding.connect(backer2).contribute(3n, { value: ethers.parseEther("2") });
      await crowdfunding.connect(backer3).contribute(4n, { value: ethers.parseEther("1.25") });

      // Before finalization: 2.5 + 3 + 3 + 1.25 = 9.75 ETH
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(ethers.parseEther("9.75"));

      await time.increaseTo(shortDeadline);
      await crowdfunding.finalizeCampaign(1n); // Successful
      await crowdfunding.finalizeCampaign(2n); // Successful
      await crowdfunding.finalizeCampaign(3n); // Failed

      // Withdraw #1 (2.5 ETH leaves) -> 7.25 ETH remains
      await crowdfunding.connect(creator1).withdrawFunds(1n);
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(ethers.parseEther("7.25"));

      // Backer 1 claims refund on #3 (1 ETH leaves) -> 6.25 ETH remains
      // Remaining = #2 Successful (3 ETH) + #3 unclaimed backer2 (2 ETH) + #4 Active (1.25 ETH) = 6.25 ETH
      await crowdfunding.connect(backer1).claimRefund(3n);
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(ethers.parseEther("6.25"));

      // Claiming ERC-20 rewards does NOT affect contract ETH balance
      await crowdfunding.connect(backer1).claimReward(1n);
      await crowdfunding.connect(backer2).claimReward(2n);
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(ethers.parseEther("6.25"));

      // Backer 2 claims refund on #3 (2 ETH leaves) & Creator 2 withdraws #2 (3 ETH leaves) -> 1.25 ETH remains (#4 Active)
      await crowdfunding.connect(backer2).claimRefund(3n);
      await crowdfunding.connect(creator2).withdrawFunds(2n);
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(ethers.parseEther("1.25"));
    });
  });
});
