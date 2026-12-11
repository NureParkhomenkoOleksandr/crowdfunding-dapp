// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title IRewardToken
/// @notice Interface for the ERC-20 reward token minted to backers of successful campaigns.
interface IRewardToken is IERC20 {
    /// @notice Emitted when reward tokens are minted by an authorized minter.
    event RewardsMinted(address indexed to, uint256 amount);

    /// @notice Mints reward tokens to a backer address.
    /// @param to Recipient address.
    /// @param amount Amount of tokens (18 decimals) to mint.
    function mint(address to, uint256 amount) external;
}
