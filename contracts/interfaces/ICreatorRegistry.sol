// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title ICreatorRegistry
/// @notice Interface for managing authorized campaign creators and their profile metadata.
interface ICreatorRegistry {
    /// @notice Stored profile of a registered campaign creator.
    struct CreatorProfile {
        address account;
        string name;
        string metadataCid;
        bool active;
        uint64 registeredAt;
    }

    /// @notice Emitted when a new creator is registered by an administrator.
    event CreatorRegistered(address indexed creator, string name, string metadataCid);

    /// @notice Emitted when an administrator activates or deactivates a creator.
    event CreatorStatusUpdated(address indexed creator, bool active);

    /// @notice Emitted when an active creator updates their profile IPFS CID.
    event CreatorMetadataUpdated(address indexed creator, string metadataCid);

    /// @notice Registers a new creator and grants them CREATOR_ROLE.
    /// @param creator Address of the creator to register.
    /// @param name Display name of the creator.
    /// @param metadataCid IPFS CID pointing to creator profile metadata.
    function registerCreator(address creator, string calldata name, string calldata metadataCid) external;

    /// @notice Enables or disables an existing creator.
    /// @param creator Address of the creator.
    /// @param active New active status.
    function setCreatorStatus(address creator, bool active) external;

    /// @notice Updates the caller's own creator profile metadata CID.
    /// @param metadataCid New IPFS CID.
    function updateCreatorMetadata(string calldata metadataCid) external;

    /// @notice Checks whether an address holds CREATOR_ROLE and is active.
    /// @param account Address to check.
    /// @return True if the address is an active registered creator.
    function isActiveCreator(address account) external view returns (bool);

    /// @notice Returns the full profile for a registered creator.
    /// @param creator Address of the creator.
    /// @return CreatorProfile struct.
    function getCreator(address creator) external view returns (CreatorProfile memory);

    /// @notice Returns a paginated slice of registered creators.
    /// @param offset Zero-based starting index.
    /// @param limit Maximum number of items to return (1..50).
    /// @return items Slice of creator profiles.
    /// @return total Total number of registered creators.
    function getCreators(uint256 offset, uint256 limit)
        external
        view
        returns (CreatorProfile[] memory items, uint256 total);

    /// @notice Returns the total number of registered creators.
    function creatorCount() external view returns (uint256);
}
