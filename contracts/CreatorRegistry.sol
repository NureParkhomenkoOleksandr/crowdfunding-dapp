// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ICreatorRegistry} from "./interfaces/ICreatorRegistry.sol";

/// @title CreatorRegistry
/// @notice Manages authorized campaign creators, their active status, and IPFS profile metadata.
contract CreatorRegistry is AccessControl, Pausable, ICreatorRegistry {
    /// @notice Role granted to active registered campaign creators.
    bytes32 public constant CREATOR_ROLE = keccak256("CREATOR_ROLE");

    /// @notice Role authorized to pause and unpause registry state transitions.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Hard upper bound for paginated queries to prevent unbounded loops.
    uint256 public constant MAX_PAGE_SIZE = 50;

    mapping(address => CreatorProfile) private _creators;
    address[] private _creatorList;

    /// @notice Thrown when a zero address is supplied where a valid address is required.
    error ZeroAddress();

    /// @notice Thrown when an empty display name is provided during creator registration.
    error EmptyName();

    /// @notice Thrown when an empty IPFS metadata CID is provided.
    error EmptyMetadataCid();

    /// @notice Thrown when attempting to register an address that is already registered.
    error CreatorAlreadyRegistered(address creator);

    /// @notice Thrown when querying or modifying a creator address that is not registered.
    error CreatorNotFound(address creator);

    /// @notice Thrown when an inactive creator attempts an action reserved for active creators.
    error CreatorInactive(address creator);

    /// @notice Thrown when a pagination limit is zero or exceeds MAX_PAGE_SIZE.
    error InvalidPaginationLimit(uint256 limit);

    /// @notice Initializes the creator registry and assigns administrative roles.
    /// @param admin Address granted DEFAULT_ADMIN_ROLE and PAUSER_ROLE.
    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    /// @inheritdoc ICreatorRegistry
    function registerCreator(
        address creator,
        string calldata name,
        string calldata metadataCid
    ) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        if (creator == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0) revert EmptyName();
        if (bytes(metadataCid).length == 0) revert EmptyMetadataCid();
        if (_creators[creator].account != address(0)) revert CreatorAlreadyRegistered(creator);

        _creators[creator] = CreatorProfile({
            account: creator,
            name: name,
            metadataCid: metadataCid,
            active: true,
            registeredAt: uint64(block.timestamp)
        });
        _creatorList.push(creator);

        _grantRole(CREATOR_ROLE, creator);
        emit CreatorRegistered(creator, name, metadataCid);
    }

    /// @inheritdoc ICreatorRegistry
    function setCreatorStatus(
        address creator,
        bool active
    ) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        CreatorProfile storage profile = _creators[creator];
        if (profile.account == address(0)) revert CreatorNotFound(creator);

        profile.active = active;
        if (active) {
            _grantRole(CREATOR_ROLE, creator);
        } else {
            _revokeRole(CREATOR_ROLE, creator);
        }

        emit CreatorStatusUpdated(creator, active);
    }

    /// @inheritdoc ICreatorRegistry
    function updateCreatorMetadata(string calldata metadataCid) external whenNotPaused {
        CreatorProfile storage profile = _creators[msg.sender];
        if (profile.account == address(0)) revert CreatorNotFound(msg.sender);
        if (!profile.active || !hasRole(CREATOR_ROLE, msg.sender)) {
            revert CreatorInactive(msg.sender);
        }
        if (bytes(metadataCid).length == 0) revert EmptyMetadataCid();

        profile.metadataCid = metadataCid;
        emit CreatorMetadataUpdated(msg.sender, metadataCid);
    }

    /// @notice Pauses state-changing registry operations.
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @notice Resumes state-changing registry operations.
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc ICreatorRegistry
    function isActiveCreator(address account) external view returns (bool) {
        return _creators[account].active && hasRole(CREATOR_ROLE, account);
    }

    /// @inheritdoc ICreatorRegistry
    function getCreator(address creator) external view returns (CreatorProfile memory) {
        CreatorProfile memory profile = _creators[creator];
        if (profile.account == address(0)) revert CreatorNotFound(creator);
        return profile;
    }

    /// @inheritdoc ICreatorRegistry
    function getCreators(
        uint256 offset,
        uint256 limit
    ) external view returns (CreatorProfile[] memory items, uint256 total) {
        if (limit == 0 || limit > MAX_PAGE_SIZE) revert InvalidPaginationLimit(limit);

        total = _creatorList.length;
        if (offset >= total) {
            return (new CreatorProfile[](0), total);
        }

        uint256 remaining = total - offset;
        uint256 size = remaining < limit ? remaining : limit;
        items = new CreatorProfile[](size);

        for (uint256 i = 0; i < size; ) {
            items[i] = _creators[_creatorList[offset + i]];
            unchecked {
                ++i;
            }
        }
    }

    /// @inheritdoc ICreatorRegistry
    function creatorCount() external view returns (uint256) {
        return _creatorList.length;
    }
}
