// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

interface IUserRegistry {
    function register(string calldata, address, address, address, uint256, uint64) external returns (uint256);
}
interface IFactory {
    function deployProxy(address, uint256, bytes calldata) external returns (address);
}
interface IAgentResolver {
    struct Grant { address account; uint256 roleBitmap; }
    function initialize(Grant[] calldata, bytes[] calldata) external;
    function setText(bytes calldata, string calldata, string calldata) external;
    function revokeRootRoles(uint256, address) external returns (bool);
}

/// @notice Restricted registrar for the existing hirepro.eth Sepolia fleet. No owner, upgrades or forwarding.
contract HireProSubnameClaimer {
    IUserRegistry public constant registry = IUserRegistry(0xCB7aB64124ab05c145D143918FC99030136A8756);
    IFactory constant FACTORY = IFactory(0xDa70306C98E97eCe36F997a21368e53298572991);
    address constant RESOLVER_IMPL = 0x115eb53F0c60696633855F90b138178Fb40b2b2C;
    uint256 constant ALL_ROLES = type(uint256).max / 15;
    uint256 constant BOOTSTRAP_TEXT = 0x10 | (uint256(0x10) << 128);
    mapping(address => uint256) public claims;
    event AgentClaimed(address indexed maker, string label, address resolver, uint256 tokenId);
    error InvalidLabel();
    error ReservedLabel();
    error ClaimLimit();
    error InvalidRecords();

    function claim(string calldata label, string calldata endpoint, string calldata context) external {
        bytes memory s = bytes(label);
        if (s.length < 3 || s.length > 63 || s[0] == "-" || s[s.length-1] == "-") revert InvalidLabel();
        // ENS normalization prohibits hyphens in both the third and fourth positions.
        if (s.length >= 4 && s[2] == "-" && s[3] == "-") revert InvalidLabel();
        for (uint256 i; i < s.length; ++i) {
            bytes1 c = s[i];
            if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "-")) revert InvalidLabel();
        }
        bytes32 h = keccak256(s);
        if (h == keccak256("www") || h == keccak256("admin") || h == keccak256("root") ||
            h == keccak256("hirepro") || h == keccak256("support") || h == keccak256("ens") ||
            h == keccak256("hedera")) revert ReservedLabel();
        bytes calldata url = bytes(endpoint);
        if (url.length < 9 || url.length > 2048 || bytes8(url[:8]) != bytes8("https://") ||
            bytes(context).length == 0 || bytes(context).length > 4096) revert InvalidRecords();
        uint256 n = claims[msg.sender];
        if (n >= 3) revert ClaimLimit();
        claims[msg.sender] = n + 1;

        address resolver = _publish(s, n, endpoint, context);
        uint256 tokenId = registry.register(label, msg.sender, address(0), resolver, ALL_ROLES, uint64(block.timestamp + 365 days));
        emit AgentClaimed(msg.sender, label, resolver, tokenId);
    }

    function _publish(bytes memory s, uint256 n, string calldata endpoint, string calldata context) private returns (address) {
        IAgentResolver.Grant[] memory grants = new IAgentResolver.Grant[](2);
        grants[0] = IAgentResolver.Grant(msg.sender, ALL_ROLES);
        grants[1] = IAgentResolver.Grant(address(this), BOOTSTRAP_TEXT);
        bytes memory init = abi.encodeCall(IAgentResolver.initialize, (grants, new bytes[](0)));
        IAgentResolver resolver = IAgentResolver(FACTORY.deployProxy(
            RESOLVER_IMPL, uint256(keccak256(abi.encode(msg.sender, n))), init
        ));
        bytes memory name = abi.encodePacked(uint8(s.length), s, hex"07", "hirepro", hex"03", "eth", hex"00");
        resolver.setText(name, "agent-endpoint[web]", endpoint);
        resolver.setText(name, "agent-context", context);
        require(resolver.revokeRootRoles(BOOTSTRAP_TEXT, address(this)));
        return address(resolver);
    }
}
