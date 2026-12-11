import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";

const SAMPLE_CID_1 = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const SAMPLE_CID_2 = "bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e";
const SAMPLE_CID_UPDATED = "bafkreicysg23kiwv34eg2d7qweipxwosdo2py4ldv42nbauguluen5v6am";

describe("CreatorRegistry", function () {
  async function deployRegistryFixture() {
    const [admin, creator1, creator2, creator3, creator4, creator5, pauser, outsider] =
      await ethers.getSigners();

    const CreatorRegistry = await ethers.getContractFactory("CreatorRegistry");
    const registry = await CreatorRegistry.deploy(admin.address);
    await registry.waitForDeployment();

    return {
      registry,
      admin,
      creator1,
      creator2,
      creator3,
      creator4,
      creator5,
      pauser,
      outsider,
    };
  }

  describe("Deployment & Constructor", function () {
    it("reverts with ZeroAddress when admin is the zero address", async function () {
      const CreatorRegistry = await ethers.getContractFactory("CreatorRegistry");
      await expect(CreatorRegistry.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        CreatorRegistry,
        "ZeroAddress"
      );
    });

    it("assigns DEFAULT_ADMIN_ROLE and PAUSER_ROLE to admin and initializes creatorCount to 0", async function () {
      const { registry, admin, outsider } = await loadFixture(deployRegistryFixture);

      const defaultAdminRole = await registry.DEFAULT_ADMIN_ROLE();
      const pauserRole = await registry.PAUSER_ROLE();

      expect(await registry.hasRole(defaultAdminRole, admin.address)).to.equal(true);
      expect(await registry.hasRole(pauserRole, admin.address)).to.equal(true);
      expect(await registry.hasRole(defaultAdminRole, outsider.address)).to.equal(false);
      expect(await registry.creatorCount()).to.equal(0n);
      expect(await registry.MAX_PAGE_SIZE()).to.equal(50n);
    });
  });

  describe("registerCreator", function () {
    it("registers a new creator, grants CREATOR_ROLE, stores profile fields, and emits CreatorRegistered", async function () {
      const { registry, admin, creator1 } = await loadFixture(deployRegistryFixture);

      const tx = await registry
        .connect(admin)
        .registerCreator(creator1.address, "Alice Studio", SAMPLE_CID_1);
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt!.blockNumber);

      await expect(tx)
        .to.emit(registry, "CreatorRegistered")
        .withArgs(creator1.address, "Alice Studio", SAMPLE_CID_1);

      const creatorRole = await registry.CREATOR_ROLE();
      expect(await registry.hasRole(creatorRole, creator1.address)).to.equal(true);
      expect(await registry.isActiveCreator(creator1.address)).to.equal(true);
      expect(await registry.creatorCount()).to.equal(1n);

      const profile = await registry.getCreator(creator1.address);
      expect(profile.account).to.equal(creator1.address);
      expect(profile.name).to.equal("Alice Studio");
      expect(profile.metadataCid).to.equal(SAMPLE_CID_1);
      expect(profile.active).to.equal(true);
      expect(profile.registeredAt).to.equal(BigInt(block!.timestamp));
    });

    it("reverts when called by a non-admin account", async function () {
      const { registry, outsider, creator1 } = await loadFixture(deployRegistryFixture);
      const defaultAdminRole = await registry.DEFAULT_ADMIN_ROLE();

      await expect(
        registry.connect(outsider).registerCreator(creator1.address, "Alice", SAMPLE_CID_1)
      )
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, defaultAdminRole);
    });

    it("reverts on ZeroAddress, EmptyName, EmptyMetadataCid, and CreatorAlreadyRegistered", async function () {
      const { registry, admin, creator1 } = await loadFixture(deployRegistryFixture);

      await expect(
        registry.connect(admin).registerCreator(ethers.ZeroAddress, "Alice", SAMPLE_CID_1)
      ).to.be.revertedWithCustomError(registry, "ZeroAddress");

      await expect(
        registry.connect(admin).registerCreator(creator1.address, "", SAMPLE_CID_1)
      ).to.be.revertedWithCustomError(registry, "EmptyName");

      await expect(
        registry.connect(admin).registerCreator(creator1.address, "Alice", "")
      ).to.be.revertedWithCustomError(registry, "EmptyMetadataCid");

      await registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1);

      await expect(
        registry.connect(admin).registerCreator(creator1.address, "Alice Duplicate", SAMPLE_CID_2)
      )
        .to.be.revertedWithCustomError(registry, "CreatorAlreadyRegistered")
        .withArgs(creator1.address);
    });

    it("reverts with EnforcedPause when registry is paused", async function () {
      const { registry, admin, creator1 } = await loadFixture(deployRegistryFixture);

      await registry.connect(admin).pause();

      await expect(
        registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1)
      ).to.be.revertedWithCustomError(registry, "EnforcedPause");
    });
  });

  describe("setCreatorStatus", function () {
    it("deactivates and reactivates a creator, toggling CREATOR_ROLE and emitting CreatorStatusUpdated", async function () {
      const { registry, admin, creator1 } = await loadFixture(deployRegistryFixture);
      const creatorRole = await registry.CREATOR_ROLE();

      await registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1);

      await expect(registry.connect(admin).setCreatorStatus(creator1.address, false))
        .to.emit(registry, "CreatorStatusUpdated")
        .withArgs(creator1.address, false);

      expect(await registry.hasRole(creatorRole, creator1.address)).to.equal(false);
      expect(await registry.isActiveCreator(creator1.address)).to.equal(false);
      expect((await registry.getCreator(creator1.address)).active).to.equal(false);

      await expect(registry.connect(admin).setCreatorStatus(creator1.address, true))
        .to.emit(registry, "CreatorStatusUpdated")
        .withArgs(creator1.address, true);

      expect(await registry.hasRole(creatorRole, creator1.address)).to.equal(true);
      expect(await registry.isActiveCreator(creator1.address)).to.equal(true);
      expect((await registry.getCreator(creator1.address)).active).to.equal(true);
    });

    it("reverts on unauthorized caller, unregistered creator, or paused state", async function () {
      const { registry, admin, creator1, outsider } = await loadFixture(deployRegistryFixture);
      const defaultAdminRole = await registry.DEFAULT_ADMIN_ROLE();

      await expect(registry.connect(outsider).setCreatorStatus(creator1.address, false))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, defaultAdminRole);

      await expect(registry.connect(admin).setCreatorStatus(creator1.address, false))
        .to.be.revertedWithCustomError(registry, "CreatorNotFound")
        .withArgs(creator1.address);

      await registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1);
      await registry.connect(admin).pause();

      await expect(
        registry.connect(admin).setCreatorStatus(creator1.address, false)
      ).to.be.revertedWithCustomError(registry, "EnforcedPause");
    });
  });

  describe("updateCreatorMetadata", function () {
    it("allows an active creator to update their metadata CID and emits CreatorMetadataUpdated", async function () {
      const { registry, admin, creator1 } = await loadFixture(deployRegistryFixture);

      await registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1);

      await expect(registry.connect(creator1).updateCreatorMetadata(SAMPLE_CID_UPDATED))
        .to.emit(registry, "CreatorMetadataUpdated")
        .withArgs(creator1.address, SAMPLE_CID_UPDATED);

      const profile = await registry.getCreator(creator1.address);
      expect(profile.metadataCid).to.equal(SAMPLE_CID_UPDATED);
    });

    it("reverts on unregistered creator, deactivated creator, revoked role, empty CID, or paused state", async function () {
      const { registry, admin, creator1, creator2, outsider } =
        await loadFixture(deployRegistryFixture);
      const creatorRole = await registry.CREATOR_ROLE();

      await expect(registry.connect(outsider).updateCreatorMetadata(SAMPLE_CID_UPDATED))
        .to.be.revertedWithCustomError(registry, "CreatorNotFound")
        .withArgs(outsider.address);

      await registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1);
      await registry.connect(admin).registerCreator(creator2.address, "Bob", SAMPLE_CID_2);

      // Empty metadata CID
      await expect(
        registry.connect(creator1).updateCreatorMetadata("")
      ).to.be.revertedWithCustomError(registry, "EmptyMetadataCid");

      // Deactivated via setCreatorStatus
      await registry.connect(admin).setCreatorStatus(creator1.address, false);
      await expect(registry.connect(creator1).updateCreatorMetadata(SAMPLE_CID_UPDATED))
        .to.be.revertedWithCustomError(registry, "CreatorInactive")
        .withArgs(creator1.address);

      // Profile active==true but CREATOR_ROLE revoked directly via AccessControl
      await registry.connect(admin).revokeRole(creatorRole, creator2.address);
      expect(await registry.isActiveCreator(creator2.address)).to.equal(false);
      await expect(registry.connect(creator2).updateCreatorMetadata(SAMPLE_CID_UPDATED))
        .to.be.revertedWithCustomError(registry, "CreatorInactive")
        .withArgs(creator2.address);

      // Paused state
      await registry.connect(admin).setCreatorStatus(creator1.address, true);
      await registry.connect(admin).pause();
      await expect(
        registry.connect(creator1).updateCreatorMetadata(SAMPLE_CID_UPDATED)
      ).to.be.revertedWithCustomError(registry, "EnforcedPause");
    });
  });

  describe("Views & Pagination", function () {
    it("reverts getCreator with CreatorNotFound for unregistered address", async function () {
      const { registry, outsider } = await loadFixture(deployRegistryFixture);

      expect(await registry.isActiveCreator(outsider.address)).to.equal(false);
      await expect(registry.getCreator(outsider.address))
        .to.be.revertedWithCustomError(registry, "CreatorNotFound")
        .withArgs(outsider.address);
    });

    it("paginates registered creators accurately and handles boundary offsets and invalid limits", async function () {
      const { registry, admin, creator1, creator2, creator3, creator4, creator5 } =
        await loadFixture(deployRegistryFixture);

      // Empty registry returns empty slice and total 0
      const [emptyItems, emptyTotal] = await registry.getCreators(0, 10);
      expect(emptyItems.length).to.equal(0);
      expect(emptyTotal).to.equal(0n);

      const creators = [creator1, creator2, creator3, creator4, creator5];
      for (let i = 0; i < creators.length; i++) {
        await registry
          .connect(admin)
          .registerCreator(creators[i].address, `Creator ${i + 1}`, SAMPLE_CID_1);
      }

      // Page 1: offset=0, limit=2 (remaining >= limit)
      const [page1, total1] = await registry.getCreators(0, 2);
      expect(total1).to.equal(5n);
      expect(page1.map((c) => c.account)).to.deep.equal([creator1.address, creator2.address]);

      // Page 2: offset=2, limit=2
      const [page2, total2] = await registry.getCreators(2, 2);
      expect(total2).to.equal(5n);
      expect(page2.map((c) => c.account)).to.deep.equal([creator3.address, creator4.address]);

      // Page 3: offset=4, limit=2 (remaining < limit)
      const [page3, total3] = await registry.getCreators(4, 2);
      expect(total3).to.equal(5n);
      expect(page3.map((c) => c.account)).to.deep.equal([creator5.address]);

      // Offset == total and offset > total return empty array
      const [atEnd, totalAtEnd] = await registry.getCreators(5, 2);
      expect(atEnd.length).to.equal(0);
      expect(totalAtEnd).to.equal(5n);

      const [pastEnd, totalPastEnd] = await registry.getCreators(10, 2);
      expect(pastEnd.length).to.equal(0);
      expect(totalPastEnd).to.equal(5n);

      // Invalid limits: 0 and 51 (> MAX_PAGE_SIZE)
      await expect(registry.getCreators(0, 0))
        .to.be.revertedWithCustomError(registry, "InvalidPaginationLimit")
        .withArgs(0);

      await expect(registry.getCreators(0, 51))
        .to.be.revertedWithCustomError(registry, "InvalidPaginationLimit")
        .withArgs(51);
    });
  });

  describe("Pause / Unpause", function () {
    it("allows PAUSER_ROLE to pause and unpause and rejects unauthorized callers", async function () {
      const { registry, admin, pauser, outsider, creator1 } =
        await loadFixture(deployRegistryFixture);
      const pauserRole = await registry.PAUSER_ROLE();

      await expect(registry.connect(outsider).pause())
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, pauserRole);

      await expect(registry.connect(outsider).unpause())
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(outsider.address, pauserRole);

      // Delegate PAUSER_ROLE to dedicated pauser
      await registry.connect(admin).grantRole(pauserRole, pauser.address);

      await expect(registry.connect(pauser).pause())
        .to.emit(registry, "Paused")
        .withArgs(pauser.address);
      expect(await registry.paused()).to.equal(true);

      await expect(registry.connect(pauser).unpause())
        .to.emit(registry, "Unpaused")
        .withArgs(pauser.address);
      expect(await registry.paused()).to.equal(false);

      // Operations resume normally after unpause
      await expect(
        registry.connect(admin).registerCreator(creator1.address, "Alice", SAMPLE_CID_1)
      ).to.emit(registry, "CreatorRegistered");
    });
  });
});
