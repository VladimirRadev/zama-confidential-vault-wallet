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

Kept while working (times in Sofia time, 2026-12-07), lightly edited.

| Time | What happened | What I would change |
| --- | --- | --- |
| 14:25 | Install: `@zama-fhe/react-sdk` lists `wagmi` as a peer dependency, marked optional. No issue. | Nothing. |
| 14:28 | The first group deposit from Node (`node()` relayer) worked first try in 60 s: one call, one transaction, a batch per leg. | Nothing; this is the best part of the SDK. |
| 14:30 | Who is allowed on which handle is written nowhere. I read the sources from Sourcify and decoded the ACL contract's events (103 logs in one join). | See the main point above. |
| 14:35 | cUSDC is an upgradeable `ConfidentialWrapper` with owner-managed observers that get wildcard user-decryption delegation. The vault trust model page does not mention it. `observers()` is empty on Sepolia and mainnet today. | One paragraph on the trust model page, with the `observers()` read to monitor. |
| 14:44 | Vite build warns about `node:url` (from `@fhevm/sdk` `wasmBaseUrl.js`) and bundles two base64 copies of the TFHE WASM (1.3 MB gzip each) plus a 4.9 MB encrypt worker. | A size budget and a recommended `wasmAssetLoadMode` for static hosts in the configuration guide. |
| 14:45 | The browser needed no proxy: the Sepolia relayer accepts browser requests, and the SDK fell back to single-threaded WASM on a page without COOP/COEP. | Nothing. |
| 14:46 | `decodeAclEvents` / `ACL_TOPICS` cover only delegation events, not `Allowed` / `AllowedForDecryption`. | A grants decoder (see above). |
| 14:50 | Decrypting 11 s after the shield failed with `NotEntitledError` ("This is not a transient failure ... needs an on-chain ACL grant"). The grant was on chain; it had not reached the KMS yet. 66 s after the shield it worked. | Say "if the grant is less than a minute old, retry" in the error, or retry inside `decryptValues` for a short window. The app now retries for a minute. |
| 15:08 | The keepers batch dispatches, callbacks and claims of about 8 batchers into one Multicall3 `aggregate3` transaction, from two EOAs (one dispatches; callbacks and claims come from either). A partner linking "your batch was dispatched" to Etherscan lands on a 127-log transaction about other vaults. | One sentence and the keeper addresses in batch-lifecycle.md. |
| 15:09 | Keeper claims arrived 2 min 12 s to 2 min 24 s after settlement, and the keeper received no grant. | Nothing; good story for PMs. |
| 15:17 | The keeper does not recover positions of canceled batches on Sepolia (0 `Quit` events in about 30 h on both USDC deposit batchers), while the SDK overview says a keeper "recovers their deposits from a canceled batch". | Align the sentence with what the operator does, or recover on Sepolia too. The UI must offer the quit. |
| 15:17 | publicnode's Sepolia RPC refuses `eth_getLogs` older than about 40 000 blocks ("pruned history unavailable"). | A note on RPC requirements for following batches and showing history. |
| 15:30 | An independent review of my ACL statements against the sources still found 8 imprecisions, for example: at dispatch the handle made publicly decryptable is the burned amount (a new handle), not the batch total handle; a claim resets the position only if the payout is non-zero. | The access-control page proposed above. |
| 16:10 | Another address joined the RWA Lending batch directly, so the public total was 11, not our 10, and the keeper claimed for both of us in one multicall. My recorder first mixed that user's claim grants into ours. | Same Multicall3 note. |
| 16:10 | The Frontier decoy batch held only our encrypted zero, decrypted to 0 and was canceled, which shows where our money went. The confidentiality page covers a lone depositor but not an empty decoy batch. | Add the empty-decoy case to "Known limits", and expose batch participant counts in the SDK so a wallet can warn its users. |
| (not SDK) | pnpm 11 refuses to run scripts while esbuild's postinstall is unapproved (`ERR_PNPM_IGNORED_BUILDS`). | Fixed with `allowBuilds: { esbuild: false }`. |


## What went well

- The group deposit is one call (`vaults.deposit(group, { vaultId, amount })`), one transaction, and returns the batch of every
  leg. It worked the first time from Node and from the browser.
- No proxy was needed: the Sepolia relayer accepts browser requests without an API key, and the SDK fell back to single-threaded
  WASM silently where the page is not cross-origin isolated.
- The building-a-UI guide (states, actions, checklist) maps one to one onto a wallet screen.
