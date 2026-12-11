// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title VulnerableCrowdfunding
/// @notice WARNING: INTENTIONALLY VULNERABLE EDUCATIONAL CONTRACT — NEVER DEPLOY TO PRODUCTION.
/// @dev Demonstrates a classic reentrancy vulnerability in claimRefund caused by violating
///      Checks-Effects-Interactions (sending ETH before resetting state) and omitting ReentrancyGuard.
contract VulnerableCrowdfunding {
    /// @notice Lifecycle states for educational campaign demonstration.
    enum CampaignState {
        Active,
        Successful,
        Failed
    }

    /// @notice Minimal campaign record used for the reentrancy demonstration.
    struct Campaign {
        address creator;
        uint256 goal;
        uint256 deadline;
        uint256 totalRaised;
        CampaignState state;
    }

    mapping(uint256 => Campaign) public campaigns;
    mapping(uint256 => mapping(address => uint256)) public contributions;
    uint256 public campaignCount;

    /// @notice Emitted when a test campaign is created.
    event CampaignCreated(uint256 indexed campaignId, address indexed creator, uint256 goal, uint256 deadline);

    /// @notice Emitted when a backer contributes ETH.
    event ContributionReceived(uint256 indexed campaignId, address indexed backer, uint256 amount);

    /// @notice Emitted when a test campaign is finalized.
    event CampaignFinalized(uint256 indexed campaignId, CampaignState newState);

    /// @notice Emitted when a refund is sent.
    event RefundClaimed(uint256 indexed campaignId, address indexed backer, uint256 amount);

    error InvalidGoal();
    error InvalidDeadline();
    error CampaignNotFound();
    error CampaignNotActive();
    error DeadlinePassed();
    error DeadlineNotReached();
    error ZeroContribution();
    error CampaignNotFailed();
    error NothingToRefund();
    error EthTransferFailed();

    /// @notice Creates a minimal campaign for local reentrancy testing.
    function createCampaign(uint256 goal, uint256 deadline) external returns (uint256 campaignId) {
        if (goal == 0) revert InvalidGoal();
        if (deadline <= block.timestamp) revert InvalidDeadline();

        campaignId = ++campaignCount;
        campaigns[campaignId] = Campaign({
            creator: msg.sender,
            goal: goal,
            deadline: deadline,
            totalRaised: 0,
            state: CampaignState.Active
        });

        emit CampaignCreated(campaignId, msg.sender, goal, deadline);
    }

    /// @notice Contributes ETH to an active campaign before its deadline.
    function contribute(uint256 campaignId) external payable {
        if (campaignId == 0 || campaignId > campaignCount) revert CampaignNotFound();
        if (msg.value == 0) revert ZeroContribution();

        Campaign storage campaign = campaigns[campaignId];
        if (campaign.state != CampaignState.Active) revert CampaignNotActive();
        if (block.timestamp >= campaign.deadline) revert DeadlinePassed();

        contributions[campaignId][msg.sender] += msg.value;
        campaign.totalRaised += msg.value;

        emit ContributionReceived(campaignId, msg.sender, msg.value);
    }

    /// @notice Finalizes an active campaign after its deadline.
    function finalizeCampaign(uint256 campaignId) external {
        if (campaignId == 0 || campaignId > campaignCount) revert CampaignNotFound();

        Campaign storage campaign = campaigns[campaignId];
        if (campaign.state != CampaignState.Active) revert CampaignNotActive();
        if (block.timestamp < campaign.deadline) revert DeadlineNotReached();

        campaign.state = campaign.totalRaised >= campaign.goal
            ? CampaignState.Successful
            : CampaignState.Failed;

        emit CampaignFinalized(campaignId, campaign.state);
    }

    /// @notice INTENTIONALLY VULNERABLE: sends ETH before clearing the caller's contribution balance.
    /// @dev No ReentrancyGuard and Interactions happen before Effects, allowing recursive draining.
    function claimRefund(uint256 campaignId) external {
        if (campaignId == 0 || campaignId > campaignCount) revert CampaignNotFound();
        if (campaigns[campaignId].state != CampaignState.Failed) revert CampaignNotFailed();

        uint256 amount = contributions[campaignId][msg.sender];
        if (amount == 0) revert NothingToRefund();

        // VULNERABILITY: External call executed BEFORE zeroing contributions[campaignId][msg.sender].
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) revert EthTransferFailed();

        contributions[campaignId][msg.sender] = 0;
        emit RefundClaimed(campaignId, msg.sender, amount);
    }
}
