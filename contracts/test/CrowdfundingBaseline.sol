// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICreatorRegistry} from "../interfaces/ICreatorRegistry.sol";
import {IRewardToken} from "../interfaces/IRewardToken.sol";
import {ICrowdfunding} from "../interfaces/ICrowdfunding.sol";

/// @title CrowdfundingBaseline
/// @notice BENCHMARK-ONLY UNOPTIMIZED BASELINE — DO NOT DEPLOY TO PRODUCTION.
/// @dev Identical business logic and security controls to Crowdfunding.sol, but WITHOUT:
///      - Optimization 1 (unpacked uint256 storage slots instead of uint96/uint64/uint32 packing),
///      - Optimization 2 (string memory instead of calldata, repeated storage reads, checked loop/counter math).
contract CrowdfundingBaseline is AccessControl, Pausable, ReentrancyGuard, ICrowdfunding {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    uint256 public constant MAX_PAGE_SIZE = 50;

    ICreatorRegistry public immutable creatorRegistry;
    IRewardToken public immutable rewardToken;
    uint256 public immutable rewardRate;

    // Unpacked storage struct: 6 fixed slots + dynamic string slot
    struct Campaign {
        address creator;
        uint256 goal;
        uint256 deadline;
        uint256 totalRaised;
        uint256 contributorCount;
        CampaignState state;
        string metadataCid;
    }

    mapping(uint256 => Campaign) private _campaigns;
    mapping(uint256 => mapping(address => uint256)) private _contributions;
    mapping(uint256 => mapping(address => bool)) private _rewardClaimed;
    uint256 private _campaignCount;

    error ZeroAddress();
    error InvalidRewardRate();
    error NotActiveCreator(address account);
    error InvalidGoal();
    error InvalidDeadline(uint256 deadline, uint256 currentTime);
    error EmptyMetadataCid();
    error CampaignNotFound(uint256 campaignId);
    error InvalidCampaignState(uint256 campaignId, CampaignState expected, CampaignState actual);
    error CampaignDeadlinePassed(uint256 campaignId, uint256 deadline);
    error CampaignStillActive(uint256 campaignId, uint256 deadline);
    error ZeroContribution();
    error AmountExceedsLimit(uint256 amount);
    error NotCampaignCreator(uint256 campaignId, address caller);
    error NothingToRefund(uint256 campaignId, address backer);
    error NoContribution(uint256 campaignId, address backer);
    error RewardAlreadyClaimed(uint256 campaignId, address backer);
    error EthTransferFailed(address recipient, uint256 amount);
    error InvalidPaginationLimit(uint256 limit);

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
        string memory metadataCid
    ) external whenNotPaused returns (uint256 campaignId) {
        if (!creatorRegistry.isActiveCreator(msg.sender)) revert NotActiveCreator(msg.sender);
        if (goal == 0) revert InvalidGoal();
        if (deadline <= block.timestamp) revert InvalidDeadline(deadline, block.timestamp);
        if (bytes(metadataCid).length == 0) revert EmptyMetadataCid();

        _campaignCount = _campaignCount + 1;
        campaignId = _campaignCount;

        _campaigns[campaignId] = Campaign({
            creator: msg.sender,
            goal: goal,
            deadline: deadline,
            totalRaised: 0,
            contributorCount: 0,
            state: CampaignState.Active,
            metadataCid: metadataCid
        });

        emit CampaignCreated(campaignId, msg.sender, goal, deadline, metadataCid);
    }

    /// @inheritdoc ICrowdfunding
    function contribute(uint256 campaignId) external payable whenNotPaused {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        if (msg.value == 0) revert ZeroContribution();
        if (msg.value > type(uint96).max) revert AmountExceedsLimit(msg.value);

        if (_campaigns[campaignId].state != CampaignState.Active) {
            revert InvalidCampaignState(
                campaignId,
                CampaignState.Active,
                _campaigns[campaignId].state
            );
        }
        if (block.timestamp >= _campaigns[campaignId].deadline) {
            revert CampaignDeadlinePassed(campaignId, _campaigns[campaignId].deadline);
        }
        if (_campaigns[campaignId].totalRaised + msg.value > type(uint96).max) {
            revert AmountExceedsLimit(_campaigns[campaignId].totalRaised + msg.value);
        }

        if (_contributions[campaignId][msg.sender] == 0) {
            _campaigns[campaignId].contributorCount = _campaigns[campaignId].contributorCount + 1;
        }
        _contributions[campaignId][msg.sender] =
            _contributions[campaignId][msg.sender] +
            msg.value;
        _campaigns[campaignId].totalRaised = _campaigns[campaignId].totalRaised + msg.value;

        emit ContributionReceived(
            campaignId,
            msg.sender,
            msg.value,
            _campaigns[campaignId].totalRaised
        );
    }

    /// @inheritdoc ICrowdfunding
    function finalizeCampaign(uint256 campaignId) external whenNotPaused {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);

        if (_campaigns[campaignId].state != CampaignState.Active) {
            revert InvalidCampaignState(
                campaignId,
                CampaignState.Active,
                _campaigns[campaignId].state
            );
        }
        if (block.timestamp < _campaigns[campaignId].deadline) {
            revert CampaignStillActive(campaignId, _campaigns[campaignId].deadline);
        }

        if (_campaigns[campaignId].totalRaised >= _campaigns[campaignId].goal) {
            _campaigns[campaignId].state = CampaignState.Successful;
        } else {
            _campaigns[campaignId].state = CampaignState.Failed;
        }

        emit CampaignFinalized(
            campaignId,
            _campaigns[campaignId].state,
            _campaigns[campaignId].totalRaised,
            _campaigns[campaignId].goal
        );
    }

    /// @inheritdoc ICrowdfunding
    function withdrawFunds(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        if (msg.sender != _campaigns[campaignId].creator) {
            revert NotCampaignCreator(campaignId, msg.sender);
        }
        if (_campaigns[campaignId].state != CampaignState.Successful) {
            revert InvalidCampaignState(
                campaignId,
                CampaignState.Successful,
                _campaigns[campaignId].state
            );
        }

        uint256 amount = _campaigns[campaignId].totalRaised;
        _campaigns[campaignId].state = CampaignState.PaidOut;
        emit FundsWithdrawn(campaignId, _campaigns[campaignId].creator, amount);

        (bool success, ) = payable(_campaigns[campaignId].creator).call{value: amount}("");
        if (!success) revert EthTransferFailed(_campaigns[campaignId].creator, amount);
    }

    /// @inheritdoc ICrowdfunding
    function claimRefund(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        if (_campaigns[campaignId].state != CampaignState.Failed) {
            revert InvalidCampaignState(
                campaignId,
                CampaignState.Failed,
                _campaigns[campaignId].state
            );
        }
        if (_contributions[campaignId][msg.sender] == 0) {
            revert NothingToRefund(campaignId, msg.sender);
        }

        uint256 amount = _contributions[campaignId][msg.sender];
        _contributions[campaignId][msg.sender] = 0;
        emit RefundClaimed(campaignId, msg.sender, amount);

        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) revert EthTransferFailed(msg.sender, amount);
    }

    /// @inheritdoc ICrowdfunding
    function claimReward(uint256 campaignId) external whenNotPaused nonReentrant {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        if (
            _campaigns[campaignId].state != CampaignState.Successful &&
            _campaigns[campaignId].state != CampaignState.PaidOut
        ) {
            revert InvalidCampaignState(
                campaignId,
                CampaignState.Successful,
                _campaigns[campaignId].state
            );
        }
        if (_contributions[campaignId][msg.sender] == 0) {
            revert NoContribution(campaignId, msg.sender);
        }
        if (_rewardClaimed[campaignId][msg.sender]) {
            revert RewardAlreadyClaimed(campaignId, msg.sender);
        }

        uint256 rewardAmount = _contributions[campaignId][msg.sender] * rewardRate;
        _rewardClaimed[campaignId][msg.sender] = true;
        emit RewardClaimed(campaignId, msg.sender, rewardAmount);

        rewardToken.mint(msg.sender, rewardAmount);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc ICrowdfunding
    function getCampaign(uint256 campaignId) external view returns (CampaignView memory) {
        if (campaignId == 0 || campaignId > _campaignCount) revert CampaignNotFound(campaignId);
        return _toCampaignView(campaignId);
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

        for (uint256 i = 0; i < size; i++) {
            uint256 id = offset + i + 1;
            items[i] = _toCampaignView(id);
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

    function _toCampaignView(uint256 id) private view returns (CampaignView memory) {
        return
            CampaignView({
                id: id,
                creator: _campaigns[id].creator,
                goal: uint96(_campaigns[id].goal),
                deadline: uint64(_campaigns[id].deadline),
                totalRaised: uint96(_campaigns[id].totalRaised),
                contributorCount: uint32(_campaigns[id].contributorCount),
                state: _campaigns[id].state,
                metadataCid: _campaigns[id].metadataCid
            });
    }
}
