// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// One review per registry-attested completed job. The submitter, not the
/// attestor or ENS owner, chooses the verdict. Ratings follow the name.
contract HireProsRatings {
    address public attestor;
    struct Counts { uint128 positive; uint128 negative; }
    mapping(bytes32 => Counts) public ratings;
    mapping(bytes32 => bool) public reviewed;
    event Reviewed(bytes32 indexed node, bytes32 indexed job, address indexed reviewer, bool positive);

    constructor(address signer) {
        require(signer != address(0), "no attestor");
        attestor = signer;
    }

    function review(bytes32 node, bytes32 job, bool positive, uint8 v, bytes32 r, bytes32 s) external {
        require(!reviewed[job], "already reviewed");
        bytes32 receipt = keccak256(abi.encode(block.chainid, address(this), node, job, msg.sender));
        require(ecrecover(keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", receipt)), v, r, s) == attestor, "invalid receipt");
        reviewed[job] = true;
        if (positive) ratings[node].positive++; else ratings[node].negative++;
        emit Reviewed(node, job, msg.sender, positive);
    }
}
