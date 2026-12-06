// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;
import "../src/HireProSubnameClaimer.sol";

interface Vm {
    function prank(address) external;
    function expectRevert() external;
    function expectRevert(bytes4) external;
}
interface Fleet {
    function grantRootRoles(uint256, address) external returns(bool);
    function revokeRootRoles(uint256, address) external returns(bool);
    function hasRootRoles(uint256, address) external view returns(bool);
    function findOwner(string calldata) external view returns(address);
    function getResolver(string calldata) external view returns(address);
}
interface TextResolver {
    function resolve(bytes calldata, bytes calldata) external view returns(bytes memory);
}
contract ClaimTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    Fleet constant fleet = Fleet(0xCB7aB64124ab05c145D143918FC99030136A8756);
    address constant operator = 0x29091aF8d1Ebe93cC75e27E27fB9F41EA2070538;
    address constant maker = address(0xcafe);
    HireProSubnameClaimer c;
    function setUp() public {
        address proxy = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
        // Match the dashboard's CREATE2 deployment, including its no-duplicate activation path.
        address expected = 0x5d2807BefcC495a5803EA3f903164f9E3363615A;
        if (expected.code.length == 0) {
            (bool ok,) = proxy.call(abi.encodePacked(keccak256("HirePros / public agent registration / v1"), type(HireProSubnameClaimer).creationCode));
            require(ok);
        }
        require(expected.codehash == keccak256(type(HireProSubnameClaimer).runtimeCode));
        c = HireProSubnameClaimer(expected);
        vm.prank(operator);
        fleet.grantRootRoles(1, address(c));
    }
    function claim(string memory label) internal {
        vm.prank(maker);
        c.claim(label, "https://maker.example", '{"hirepros":{"skill":"notes"}}');
    }
    function testPublicClaimOnOfficialContracts() public {
        string memory label = "fork-maker-test";
        require(!fleet.hasRootRoles(1, maker));
        claim(label);
        require(fleet.findOwner(label) == maker);
        address r = fleet.getResolver(label);
        require(Fleet(r).hasRootRoles(0x10, maker) && !Fleet(r).hasRootRoles(0x10,address(c)));
        bytes32 parent = keccak256(abi.encodePacked(keccak256(abi.encodePacked(bytes32(0),keccak256("eth"))),keccak256("hirepro")));
        bytes32 node = keccak256(abi.encodePacked(parent, keccak256(bytes(label))));
        bytes memory dns = abi.encodePacked(uint8(bytes(label).length), label, hex"07", "hirepro", hex"03", "eth", hex"00");
        require(keccak256(TextResolver(r).resolve(dns, abi.encodeWithSignature("text(bytes32,string)",node,"agent-endpoint[web]"))) == keccak256(abi.encode("https://maker.example")));
        require(keccak256(TextResolver(r).resolve(dns, abi.encodeWithSignature("text(bytes32,string)",node,"agent-context"))) == keccak256(abi.encode('{"hirepros":{"skill":"notes"}}')));
        vm.expectRevert(); claim(label);
        require(c.claims(maker) == 1);
    }
    function testBaselineRulesAndRevocation() public {
        vm.expectRevert(HireProSubnameClaimer.ReservedLabel.selector); claim("admin");
        vm.expectRevert(HireProSubnameClaimer.InvalidLabel.selector); claim("ab--test");
        vm.expectRevert(HireProSubnameClaimer.InvalidLabel.selector); claim("xy");
        claim("fork-limit-alpha"); claim("fork-limit-beta"); claim("fork-limit-gamma");
        vm.expectRevert(HireProSubnameClaimer.ClaimLimit.selector); claim("fork-limit-delta");
        vm.prank(operator); fleet.revokeRootRoles(1,address(c));
        vm.expectRevert(); vm.prank(address(0xbeef)); c.claim("fork-after-revoke","https://maker.example","{}");
        require(c.claims(address(0xbeef)) == 0);
    }
}
