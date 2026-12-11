import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";

describe("RewardToken", function () {
  async function deployTokenFixture() {
    const [admin, minter, backer1, backer2, outsider] = await ethers.getSigners();

    const RewardToken = await ethers.getContractFactory("RewardToken");
    const token = await RewardToken.deploy("CrowdFund Reward", "CFR", admin.address);
    await token.waitForDeployment();

    const minterRole = await token.MINTER_ROLE();
    await token.connect(admin).grantRole(minterRole, minter.address);

    return { token, admin, minter, backer1, backer2, outsider, minterRole };
  }

  describe("Deployment & Constructor", function () {
    it("reverts with ZeroAddress when admin is the zero address", async function () {
      const RewardToken = await ethers.getContractFactory("RewardToken");
      await expect(
        RewardToken.deploy("CrowdFund Reward", "CFR", ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(RewardToken, "ZeroAddress");
    });

    it("sets ERC-20 metadata, 18 decimals, zero initial supply, and admin role", async function () {
      const { token, admin, outsider } = await loadFixture(deployTokenFixture);
      const defaultAdminRole = await token.DEFAULT_ADMIN_ROLE();

      expect(await token.name()).to.equal("CrowdFund Reward");
      expect(await token.symbol()).to.equal("CFR");
      expect(await token.decimals()).to.equal(18n);
      expect(await token.totalSupply()).to.equal(0n);
      expect(await token.hasRole(defaultAdminRole, admin.address)).to.equal(true);
      expect(await token.hasRole(defaultAdminRole, outsider.address)).to.equal(false);
    });
  });

  describe("mint", function () {
    it("mints tokens for MINTER_ROLE, updates balance & totalSupply, and emits Transfer & RewardsMinted", async function () {
      const { token, minter, backer1 } = await loadFixture(deployTokenFixture);
      const amount = ethers.parseEther("250");

      await expect(token.connect(minter).mint(backer1.address, amount))
        .to.emit(token, "Transfer")
        .withArgs(ethers.ZeroAddress, backer1.address, amount)
        .and.to.emit(token, "RewardsMinted")
        .withArgs(backer1.address, amount);

      expect(await token.balanceOf(backer1.address)).to.equal(amount);
      expect(await token.totalSupply()).to.equal(amount);
    });

    it("reverts when called by a non-minter account", async function () {
      const { token, outsider, backer1, minterRole } = await loadFixture(deployTokenFixture);

      await expect(token.connect(outsider).mint(backer1.address, ethers.parseEther("10")))
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, minterRole);
    });

    it("reverts on ZeroAddress recipient or ZeroAmount", async function () {
      const { token, minter, backer1 } = await loadFixture(deployTokenFixture);

      await expect(
        token.connect(minter).mint(ethers.ZeroAddress, ethers.parseEther("1"))
      ).to.be.revertedWithCustomError(token, "ZeroAddress");

      await expect(
        token.connect(minter).mint(backer1.address, 0n)
      ).to.be.revertedWithCustomError(token, "ZeroAmount");
    });

    it("reverts with EnforcedPause when token is paused", async function () {
      const { token, admin, minter, backer1 } = await loadFixture(deployTokenFixture);

      await token.connect(admin).pause();

      await expect(
        token.connect(minter).mint(backer1.address, ethers.parseEther("5"))
      ).to.be.revertedWithCustomError(token, "EnforcedPause");
    });
  });

  describe("Pause / Unpause & Transfers", function () {
    it("restricts pause and unpause strictly to DEFAULT_ADMIN_ROLE", async function () {
      const { token, outsider, minter } = await loadFixture(deployTokenFixture);
      const defaultAdminRole = await token.DEFAULT_ADMIN_ROLE();

      await expect(token.connect(outsider).pause())
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, defaultAdminRole);

      await expect(token.connect(minter).unpause())
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount")
        .withArgs(minter.address, defaultAdminRole);
    });

    it("blocks ERC-20 transfers while paused and restores minting and transfers after unpause", async function () {
      const { token, admin, minter, backer1, backer2 } = await loadFixture(deployTokenFixture);
      const mintAmount = ethers.parseEther("100");
      const transferAmount = ethers.parseEther("40");

      await token.connect(minter).mint(backer1.address, mintAmount);

      await expect(token.connect(admin).pause())
        .to.emit(token, "Paused")
        .withArgs(admin.address);

      await expect(
        token.connect(backer1).transfer(backer2.address, transferAmount)
      ).to.be.revertedWithCustomError(token, "EnforcedPause");

      await expect(token.connect(admin).unpause())
        .to.emit(token, "Unpaused")
        .withArgs(admin.address);

      await expect(token.connect(backer1).transfer(backer2.address, transferAmount))
        .to.emit(token, "Transfer")
        .withArgs(backer1.address, backer2.address, transferAmount);

      expect(await token.balanceOf(backer1.address)).to.equal(ethers.parseEther("60"));
      expect(await token.balanceOf(backer2.address)).to.equal(transferAmount);

      // Minting also works again after unpause
      await token.connect(minter).mint(backer2.address, ethers.parseEther("10"));
      expect(await token.balanceOf(backer2.address)).to.equal(ethers.parseEther("50"));
    });
  });
});
