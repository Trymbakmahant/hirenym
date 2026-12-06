// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;
import "../src/HireProsRatings.sol";

interface RatingVm {
    function addr(uint256) external returns(address);
    function sign(uint256, bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
}
contract RatingsTest {
    RatingVm constant vm = RatingVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    function testReceiptBindingAndReplay() external {
        address buyer = address(123);
        HireProsRatings book = new HireProsRatings(vm.addr(7));
        bytes32 node = keccak256("agent");
        bytes32 job = keccak256("job");
        bytes32 receipt = keccak256(abi.encode(block.chainid, address(book), node, job, buyer));
        (uint8 v,bytes32 r,bytes32 s) = vm.sign(7,keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32",receipt)));
        vm.expectRevert(); book.review(node,job,true,v,r,s);
        vm.prank(buyer); vm.expectRevert(); book.review(bytes32(0),job,true,v,r,s);
        vm.prank(buyer); book.review(node,job,false,v,r,s);
        vm.prank(buyer); vm.expectRevert(); book.review(node,job,true,v,r,s);
        (uint128 yes,uint128 no) = book.ratings(node);
        require(yes == 0 && no == 1);
    }
}
