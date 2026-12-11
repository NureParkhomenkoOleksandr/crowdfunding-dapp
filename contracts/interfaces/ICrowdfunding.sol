// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title ICrowdfunding
/// @notice Interface for the main crowdfunding contract supporting ETH funding, pull refunds, and ERC-20 rewards.
interface ICrowdfunding {
    /// @notice Monotonic lifecycle states of a crowdfunding campaign.
    enum CampaignState {
        Active,
        Successful,
        Failed,
        PaidOut
    }

    /// @notice Read-only view projection of a campaign including its identifier.
    struct CampaignView {
        uint256 id;
        address creator;
        uint96 goal;
        uint64 deadline;
        uint96 totalRaised;
        uint32 contributorCount;
        CampaignState state;
        string metadataCid;
    }

    /// @notice Emitted when a registered creator creates a new campaign.
    event CampaignCreated(
        uint256 indexed campaignId,
        address indexed creator,
        uint256 goal,
        uint256 deadline,
        string metadataCid
    );

    /// @notice Emitted when a backer contributes ETH to an active campaign.
    event ContributionReceived(
        uint256 indexed campaignId,
        address indexed backer,
        uint256 amount,
        uint256 totalRaised
    );

    /// @notice Emitted when a campaign is finalized after its deadline.
    event CampaignFinalized(
        uint256 indexed campaignId,
        CampaignState newState,
        uint256 totalRaised,
        uint256 goal
    );

    /// @notice Emitted when a creator withdraws raised ETH from a successful campaign.
    event FundsWithdrawn(uint256 indexed campaignId, address indexed creator, uint256 amount);

    /// @notice Emitted when a backer pulls their ETH refund from a failed campaign.
    event RefundClaimed(uint256 indexed campaignId, address indexed backer, uint256 amount);

    /// @notice Emitted when a backer claims ERC-20 reward tokens for a successful campaign.
    event RewardClaimed(uint256 indexed campaignId, address indexed backer, uint256 rewardAmount);

    /// @notice Creates a new crowdfunding campaign.
    /// @param goal Target funding amount in wei (must be > 0).
    /// @param deadline Unix timestamp after which contributions close.
    /// @param metadataCid IPFS CID referencing campaign metadata JSON.
    /// @return campaignId Newly assigned 1-based campaign identifier.
    function createCampaign(uint96 goal, uint64 deadline, string calldata metadataCid)
        external
        returns (uint256 campaignId);

    /// @notice Contributes ETH to an active campaign before its deadline.
    /// @param campaignId Identifier of the target campaign.
    function contribute(uint256 campaignId) external payable;

    /// @notice Finalizes an active campaign once its deadline has been reached.
    /// @param campaignId Identifier of the campaign to finalize.
    function finalizeCampaign(uint256 campaignId) external;

    /// @notice Allows the campaign creator to pull raised ETH after a successful campaign.
    /// @param campaignId Identifier of the successful campaign.
    function withdrawFunds(uint256 campaignId) external;

    /// @notice Allows a backer to pull their ETH refund from a failed campaign.
    /// @param campaignId Identifier of the failed campaign.
    function claimRefund(uint256 campaignId) external;

    /// @notice Allows a backer to claim ERC-20 reward tokens for a successful campaign.
    /// @param campaignId Identifier of the successful or paid-out campaign.
    function claimReward(uint256 campaignId) external;

    /// @notice Returns full view data for a single campaign.
    /// @param campaignId Campaign identifier.
    function getCampaign(uint256 campaignId) external view returns (CampaignView memory);

    /// @notice Returns a paginated slice of campaigns (1-based IDs indexed by 0-based offset).
    /// @param offset Zero-based starting index.
    /// @param limit Maximum number of campaigns to return (1..50).
    /// @return items Array of campaign views.
    /// @return total Total number of campaigns created.
    function getCampaigns(uint256 offset, uint256 limit)
        external
        view
        returns (CampaignView[] memory items, uint256 total);

    /// @notice Returns the ETH contribution amount of a backer for a campaign.
    function getContribution(uint256 campaignId, address backer) external view returns (uint256);

    /// @notice Returns whether a backer has already claimed their ERC-20 reward for a campaign.
    function hasClaimedReward(uint256 campaignId, address backer) external view returns (bool);

    /// @notice Returns total number of created campaigns.
    function campaignCount() external view returns (uint256);
}
