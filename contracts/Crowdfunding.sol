// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICreatorRegistry} from "./interfaces/ICreatorRegistry.sol";
import {IRewardToken} from "./interfaces/IRewardToken.sol";
import {ICrowdfunding} from "./interfaces/ICrowdfunding.sol";

/// @title Crowdfunding
/// @notice Main crowdfunding contract supporting ETH contributions, pull refunds, creator payouts, and ERC-20 rewards.
contract Crowdfunding is AccessControl, Pausable, ReentrancyGuard, ICrowdfunding {
    /// @notice Role authorized to pause and unpause crowdfunding operations.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Hard upper bound for paginated queries to prevent unbounded loops.
    uint256 public constant MAX_PAGE_SIZE = 50;

    /// @notice Reference to the creator registry used to validate active campaign creators.
    ICreatorRegistry public immutable creatorRegistry;

    /// @notice Reference to the ERC-20 reward token minted for successful campaign backers.
    IRewardToken public immutable rewardToken;

    /// @notice Multiplier converting wei contributed into ERC-20 reward token base units.
    uint256 public immutable rewardRate;

    /// @notice Storage-packed campaign record (2 fixed slots + dynamic IPFS CID string).
    struct Campaign {
        // Slot 0: 20 + 8 + 1 = 29 bytes
        address creator;
        uint64 deadline;
        CampaignState state;
        // Slot 1: 12 + 12 + 4 = 28 bytes
        uint96 goal;
        uint96 totalRaised;
        uint32 contributorCount;
        // Slot 2+: dynamic string
        string metadataCid;
    }

    mapping(uint256 => Campaign) private _campaigns;
    mapping(uint256 => mapping(address => uint96)) private _contributions;
    mapping(uint256 => mapping(address => bool)) private _rewardClaimed;
    uint256 private _campaignCount;

    /// @notice Thrown when a zero address is supplied in constructor configuration.
    error ZeroAddress();

    /// @notice Thrown when rewardRate is configured as zero.
    error InvalidRewardRate();

    /// @notice Thrown when a caller is not an active registered creator.
    error NotActiveCreator(address account);

    /// @notice Thrown when a campaign goal is zero.
    error InvalidGoal();

    /// @notice Thrown when a campaign deadline is not strictly in the future.
    error InvalidDeadline(uint256 deadline, uint256 currentTime);

    /// @notice Thrown when an empty IPFS metadata CID is supplied.
    error EmptyMetadataCid();

    /// @notice Thrown when referencing a non-existent campaign ID.
    error CampaignNotFound(uint256 campaignId);

    /// @notice Thrown when a campaign is not in the required lifecycle state.
    error InvalidCampaignState(uint256 campaignId, CampaignState expected, CampaignState actual);

    /// @notice Thrown when attempting to contribute at or after the campaign deadline.
    error CampaignDeadlinePassed(uint256 campaignId, uint256 deadline);

    /// @notice Thrown when attempting to finalize a campaign before its deadline.
    error CampaignStillActive(uint256 campaignId, uint256 deadline);

    /// @notice Thrown when a contribution sends zero ETH.
    error ZeroContribution();

    /// @notice Thrown when a contribution or cumulative campaign total exceeds uint96 capacity.
    error AmountExceedsLimit(uint256 amount);

    /// @notice Thrown when a non-creator attempts to withdraw campaign funds.
    error NotCampaignCreator(uint256 campaignId, address caller);

    /// @notice Thrown when a backer requests a refund with zero refundable contribution.
    error NothingToRefund(uint256 campaignId, address backer);

    /// @notice Thrown when a caller without a contribution attempts to claim rewards.
    error NoContribution(uint256 campaignId, address backer);

    /// @notice Thrown when a backer attempts to claim rewards for the same campaign twice.
    error RewardAlreadyClaimed(uint256 campaignId, address backer);

    /// @notice Thrown when an ETH transfer via low-level call fails.
    error EthTransferFailed(address recipient, uint256 amount);

    /// @notice Thrown when a pagination limit is zero or exceeds MAX_PAGE_SIZE.
    error InvalidPaginationLimit(uint256 limit);

    /// @notice Initializes immutable dependencies, reward rate, and administrative roles.
    /// @param creatorRegistry_ Address of the CreatorRegistry contract.
    /// @param rewardToken_ Address of the RewardToken contract.
    /// @param rewardRate_ Reward tokens (in smallest units) per wei contributed.
    /// @param admin Address granted DEFAULT_ADMIN_ROLE and PAUSER_ROLE.
    constructor(
        address creatorRegistry_,
        address rewardToken_,
        uint256 rewardRate_,
        address admin
    ) {
        if (
            creatorRegistry_ == address(0) ||
            rewardToken_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddress();
        }
        if (rewardRate_ == 0) revert InvalidRewardRate();

        creatorRegistry = ICreatorRegistry(creatorRegistry_);
        rewardToken = IRewardToken(rewardToken_);
        rewardRate = rewardRate_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    /// @inheritdoc ICrowdfunding
    function createCampaign(
        uint96 goal,
        uint64 deadline,
        string calldata metadataCid
    ) external whenNotPaused returns (uint256 campaignId) {
        if (!creatorRegistry.isActiveCreator(msg.sender)) revert NotActiveCreator(msg.sender);
        if (goal == 0) revert InvalidGoal();
        if (deadline <= block.timestamp) revert InvalidDeadline(deadline, block.timestamp);
        if (bytes(metadataCid).length == 0) revert EmptyMetadataCid();

        unchecked {
            campaignId = ++_campaignCount;
        }

        _campaigns[campaignId] = Campaign({
            creator: msg.sender,
            deadline: deadline,
            state: CampaignState.Active,
            goal: goal,
            totalRaised: 0,
            contributorCount: 0,
            metadataCid: metadataCid
        });

        emit CampaignCreated(campaignId, msg.sender, goal, deadline, metadataCid);
    }

    /// @inheritdoc ICrowdfunding
    function contribute(uint256 campaignId) external payable whenNotPaused {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        if (msg.value == 0) revert ZeroContribution();
        if (msg.value > type(uint96).max) revert AmountExceedsLimit(msg.value);

        Campaign storage campaign = _campaigns[campaignId];
        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Active) {
            revert InvalidCampaignState(campaignId, CampaignState.Active, currentState);
        }

        uint64 deadline = campaign.deadline;
        if (block.timestamp >= deadline) revert CampaignDeadlinePassed(campaignId, deadline);

        uint256 newTotalRaised = uint256(campaign.totalRaised) + msg.value;
        if (newTotalRaised > type(uint96).max) revert AmountExceedsLimit(newTotalRaised);

        uint96 previousContribution = _contributions[campaignId][msg.sender];
        unchecked {
            _contributions[campaignId][msg.sender] = previousContribution + uint96(msg.value);
            campaign.totalRaised = uint96(newTotalRaised);
            if (previousContribution == 0) {
                campaign.contributorCount += 1;
            }
        }

        emit ContributionReceived(campaignId, msg.sender, msg.value, newTotalRaised);
    }

    /// @inheritdoc ICrowdfunding
    function finalizeCampaign(uint256 campaignId) external whenNotPaused {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Active) {
            revert InvalidCampaignState(campaignId, CampaignState.Active, currentState);
        }

        uint64 deadline = campaign.deadline;
        if (block.timestamp < deadline) revert CampaignStillActive(campaignId, deadline);

        uint96 raised = campaign.totalRaised;
        uint96 goal = campaign.goal;
        CampaignState newState = raised >= goal ? CampaignState.Successful : CampaignState.Failed;
        campaign.state = newState;

        emit CampaignFinalized(campaignId, newState, raised, goal);
    }

    /// @inheritdoc ICrowdfunding
    function withdrawFunds(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        address creator = campaign.creator;
        if (msg.sender != creator) revert NotCampaignCreator(campaignId, msg.sender);

        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Successful) {
            revert InvalidCampaignState(campaignId, CampaignState.Successful, currentState);
        }

        uint256 amount = campaign.totalRaised;
        campaign.state = CampaignState.PaidOut;
        emit FundsWithdrawn(campaignId, creator, amount);

        (bool success, ) = payable(creator).call{value: amount}("");
        if (!success) revert EthTransferFailed(creator, amount);
    }

    /// @inheritdoc ICrowdfunding
    function claimRefund(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Failed) {
            revert InvalidCampaignState(campaignId, CampaignState.Failed, currentState);
        }

        uint256 contributed = _contributions[campaignId][msg.sender];
        if (contributed == 0) revert NothingToRefund(campaignId, msg.sender);

        _contributions[campaignId][msg.sender] = 0;
        emit RefundClaimed(campaignId, msg.sender, contributed);

        (bool success, ) = payable(msg.sender).call{value: contributed}("");
        if (!success) revert EthTransferFailed(msg.sender, contributed);
    }

    /// @inheritdoc ICrowdfunding
    function claimReward(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        Campaign storage campaign = _campaigns[campaignId];
        CampaignState currentState = campaign.state;
        if (currentState != CampaignState.Successful && currentState != CampaignState.PaidOut) {
            revert InvalidCampaignState(campaignId, CampaignState.Successful, currentState);
        }

        uint256 contributed = _contributions[campaignId][msg.sender];
        if (contributed == 0) revert NoContribution(campaignId, msg.sender);
        if (_rewardClaimed[campaignId][msg.sender]) {
            revert RewardAlreadyClaimed(campaignId, msg.sender);
        }

        uint256 rewardAmount = contributed * rewardRate;
        _rewardClaimed[campaignId][msg.sender] = true;
        emit RewardClaimed(campaignId, msg.sender, rewardAmount);

        rewardToken.mint(msg.sender, rewardAmount);
    }

    /// @notice Pauses all state-changing crowdfunding operations.
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @notice Resumes all state-changing crowdfunding operations.
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc ICrowdfunding
    function getCampaign(uint256 campaignId) external view returns (CampaignView memory) {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        return _toCampaignView(campaignId, _campaigns[campaignId]);
    }

    /// @inheritdoc ICrowdfunding
    function getCampaigns(
        uint256 offset,
        uint256 limit
    ) external view returns (CampaignView[] memory items, uint256 total) {
        if (limit == 0 || limit > MAX_PAGE_SIZE) revert InvalidPaginationLimit(limit);

        total = _campaignCount;
        if (offset >= total) {
            return (new CampaignView[](0), total);
        }

        uint256 remaining = total - offset;
        uint256 size = remaining < limit ? remaining : limit;
        items = new CampaignView[](size);

        for (uint256 i = 0; i < size; ) {
            uint256 id = offset + i + 1;
            items[i] = _toCampaignView(id, _campaigns[id]);
            unchecked {
                ++i;
            }
        }
    }

    /// @inheritdoc ICrowdfunding
    function getContribution(uint256 campaignId, address backer) external view returns (uint256) {
        return _contributions[campaignId][backer];
    }

    /// @inheritdoc ICrowdfunding
    function hasClaimedReward(uint256 campaignId, address backer) external view returns (bool) {
        return _rewardClaimed[campaignId][backer];
    }

    /// @inheritdoc ICrowdfunding
    function campaignCount() external view returns (uint256) {
        return _campaignCount;
    }

    /// @notice Converts an internal storage Campaign record to a CampaignView memory struct.
    function _toCampaignView(
        uint256 id,
        Campaign storage campaign
    ) private view returns (CampaignView memory) {
        return
            CampaignView({
                id: id,
                creator: campaign.creator,
                goal: campaign.goal,
                deadline: campaign.deadline,
                totalRaised: campaign.totalRaised,
                contributorCount: campaign.contributorCount,
                state: campaign.state,
                metadataCid: campaign.metadataCid
            });
    }
}
