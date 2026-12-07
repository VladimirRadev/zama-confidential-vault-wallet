# Approach and product feedback

## The one thing that cost the most time: "who can decrypt this?" has no answer in the SDK or the vault docs

**What happened.** The deliverable asks, for every encrypted value of a deposit, who is granted access, by which call, and who can
decrypt it. Neither the SDK docs nor the Confidential Vault docs contain that map. The vault docs say, correctly but only in
general, that "the batcher grants the user FHE permission to decrypt their own position handle" and that "FHE permissions grant
computation, never decryption". To get the real answer I had to:

1. Download the verified sources of the batchers, the router and the cUSDC implementation from Sourcify and read
   `VaultBatcherConfidential`, OpenZeppelin's `BatcherConfidential` (0.5.3), `VaultBatcherConfidentialRouter`,
   `ERC7984Upgradeable._update` and `ConfidentialWrapper`.
2. Find the FHEVM ACL contract address in the SDK's chain preset, fetch its ABI, and decode its `Allowed(caller, account, handle)`
   and `AllowedForDecryption(caller, handles)` events from our receipts. One group deposit emits **103 logs and 45 persistent
   grants** over 19 distinct handles; nothing names them.
3. Name each handle by matching it against the `Joined` / `ConfidentialTransfer` events and against `confidentialBalanceOf`,
   `deposits` and `totalDeposits` read at the transaction's block (`src/core/annotate.ts`).

That took about an hour of the working time (reading, decoding, then an independent review of my statements against the
sources, which still found 8 imprecisions), and it surfaced facts a partner's security review would want up front:

- **The first join of a batch makes the batch total the same handle as the joined amount** (`FHESafeMath.tryIncrease` returns
  `delta` when the old total is uninitialized), so that total also carries the transfer's grants to the router and cUSDC. Harmless
  (no account is allowed), but it contradicts a naive reading of "the total is only allowed to the batcher".
- **cUSDC is a `ConfidentialWrapper` with owner-managed "observers"** that receive wildcard user-decryption delegation
  (`FHE.delegateUserDecryptionWithoutExpiration(observer, 0xFFfF...FfFF)`) over every handle cUSDC is allowed on, which includes
  every balance, every transfer amount and every per-leg amount moved by the router. `observers()` is empty on Sepolia and on
  mainnet cUSDC today, but the vault trust model page does not mention this path, and the wrapper is UUPS-upgradeable while the
  trust page stresses that the batchers are not.
- **The SDK already decodes ACL events, but only the delegation ones** (`decodeAclEvents`, `ACL_TOPICS`), not `Allowed` /
  `AllowedForDecryption`.

**What I would change.**

1. Add an "Access control of a deposit" page to the Confidential Vault docs: one table per transaction (join, dispatch, settle,
   claim, quit), one row per handle, with the grantees, the call (`allow`, `allowThis`, `allowTransient`,
   `makePubliclyDecryptable`) and "can an account decrypt it". This is the page every wallet, exchange and custodian will ask for.
2. Ship a `decodeAclGrants(receipt)` helper (or extend `decodeAclEvents`) that returns `{ handle, grantee, grantedBy, persistent }`
   and a `describeHandles(receipt, account)` in the vault client that names positions, totals and balances. Our
   `src/core/annotate.ts` is a working prototype of both in about 250 lines.
3. Mention the wrapper observers (and the wrapper upgradeability) on the trust model page, with the `observers()` read a partner
   can monitor.

## Friction log

Kept while working (times in Sofia time, 2026-12-07). The raw log with every entry is below, lightly edited.

_FRICTION_LOG_

## What went well

- The group deposit is one call (`vaults.deposit(group, { vaultId, amount })`), one transaction, and returns the batch of every
  leg. It worked the first time from Node and from the browser.
- No proxy was needed: the Sepolia relayer accepts browser requests without an API key, and the SDK fell back to single-threaded
  WASM silently where the page is not cross-origin isolated.
- The building-a-UI guide (states, actions, checklist) maps one to one onto a wallet screen.
