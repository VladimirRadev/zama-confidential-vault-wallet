# Larkspur Wallet Earn: private stablecoin yield on Zama confidential vaults

- **Hosted app (live + demo replay):** https://vladimirradev.github.io/zama-confidential-vault-wallet/ (demo replay without a wallet: https://vladimirradev.github.io/zama-confidential-vault-wallet/#/demo)
- **Video walkthrough (7 min 20 s):** [zama-larkspur-walkthrough.mp4](https://github.com/VladimirRadev/zama-confidential-vault-wallet/releases/download/v1.0-walkthrough/zama-larkspur-walkthrough.mp4) (release [v1.0-walkthrough](https://github.com/VladimirRadev/zama-confidential-vault-wallet/releases/tag/v1.0-walkthrough))
  The narration in the video is Vladimir's AI avatar (his own face and voice model).

Larkspur Wallet is a **fictional** self-custodial wallet. This repository is its "Earn" screen: a user moves USDC into a private
balance, deposits it into a yield vault through Zama's Confidential Vault protocol, follows the hourly batch until the vault
shares arrive, and withdraws again through a redeem batch. It runs on Sepolia against the protocol's staging deployment, with the
Zama SDK from npm (`@zama-fhe/sdk@3.9.2`, `@zama-fhe/react-sdk@3.9.2`, the `latest` dist-tag on 2026-12-07).

**Our recorded run (Sepolia, 2026-12-07, Sofia time).** Embedded wallet `0x0Ce41686BdC551F930BA1DDeB4637B1368849116`.
Shield 20 USDC at 14:50, deposit 10 into RWA Lending through the group at 15:06:48, batch dispatched at 16:03 (after 56 min 12 s),
settled at 16:05, shares delivered by the keeper at 16:07:12; withdrawal of the 10 shares at 16:09, dispatched at 17:03 (after
54 min), settled at 17:05, dollars delivered at 17:07:12; 20 USDC back to the public balance at 17:08:36. 19 transactions: 9 sent
by the user, 10 by the protocol's keepers. Every step, with its grants, is in [`public/demo/run.json`](public/demo/run.json).

## Why a wallet, and what was adapted

A self-custodial wallet holds the user's key and signs for them, so it is the partner for which "confidential" has to be true
end to end: nobody but the user, not even the wallet company, should learn amounts. That shaped the app:

| Decision | Why |
| --- | --- |
| Two signers on one code path: an **embedded wallet** (key held by the wallet on the device; testnet only, kept in localStorage) and an **injected EIP-1193 wallet** (MetaMask). | The embedded mode is how Larkspur itself signs. The injected mode lets a partner engineer try it with their own wallet. Our recorded run uses the embedded mode. |
| User-facing copy says "private balance", "queued", "the group leaves at 15:58 at the earliest", "done for you by the network". A toggle, **Explain for the partner session**, reveals the technical layer. | The wallet's users must not need to know what a batch, a handle or a KMS is; the partner's PMs and engineers need both layers side by side. |
| Deposits and withdrawals always go **through the vault group** (`defineVaultGroup` with the two USDC vaults), never one vault on its own. | SDK privacy rule "Join through the group": every Larkspur deposit touches both vaults, the chosen one with the amount and the other with an encrypted zero, so the chosen vault is hidden among the wallet's users. |
| The chosen vault and every leg's batch are kept in the user's own storage only; the private amounts are decrypted only after a click, all legs together. | SDK rules "Keep the chosen vault in the user's own storage" and "Decrypt every leg together"; building-a-UI checklist "decrypted only after a click". |
| The UI says "queued", not "deposited", follows each batch with `useBatch`, and offers **Claim now** and **Cancel** only when `batch.actions` lists them. The keeper normally claims; our claim is the fallback. | Building-a-UI guide. In our run the keeper delivered every claim. |
| Shielding is presented as a visible move, with advice to keep a standing private balance. | The shield amount is public and bounds the next deposit (protocol confidentiality page). |
| Every action is recorded into a run log with its transaction, its sender, and every ACL grant read from the transaction's ACL events. The demo mode replays that log. | The challenge's demo-mode requirement, and the only way to show precisely who can decrypt what. |

## What the demo mode shows

`#/demo` replays our own Sepolia run from [`public/demo/run.json`](public/demo/run.json) (recorded data, not mock data). For each
step: what the wallet told its user, the technical layer, who sent the transaction (user or keeper), the contract and function,
the Etherscan link, the batch and its state, and a **Who can see what** panel:

- **Granted to you**: persistent `FHE.allow` grants to the user, read from the ACL contract's `Allowed` events in that receipt.
- **Made publicly decryptable**: `FHE.makePubliclyDecryptable`, read from `AllowedForDecryption` events (batch totals at dispatch, unshield amounts).
- **Granted to contracts**: persistent grants to the router, batchers and token contracts (so they can compute later).
- **Transient grants**: `FHE.allowTransient` calls, from the verified contract source (transient storage emits no event).
- **Decryptions**: user decryptions (EIP-712 permit, relayer, KMS) with what was decrypted and when; public decryptions with the cleartext the keeper put on chain.

Waits are shown with their measured durations from the recorded timestamps. Next, previous, autoplay and arrow keys work.

## Run it locally (partner engineer)

Requirements: Node 22 or later, pnpm 11 (`corepack enable`).

```bash
pnpm install
cp .env.example .env        # optional: every variable has a working default
pnpm dev                    # http://localhost:5173
```

- Open `#/live`. Choose **Create a new test wallet** (then send it about 0.01 Sepolia ETH) or **Connect browser wallet**.
- Click **Get 25 test USDC** (the Sepolia mock has a public `mint`), **Make private**, **Show my private amounts**, then pick a
  vault and **Deposit privately**. The deposit waits up to 58 minutes for its batch; the activity list updates on its own.
- When the shares arrived, **Show my private amounts** again, then **Withdraw privately** (shares), and when that batch is done,
  **Move to public balance**.
- **Export run JSON** downloads your own run in the demo format; drop it in `public/demo/run.json` to replay it.

Checks: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm verify:addresses` (reads every address below on chain).

Node scripts (they read `PRIVATE_KEY` or `WALLET_FILE` from `.env`; the key is never printed):

| Script | What it does |
| --- | --- |
| `scripts/verify-addresses.ts` | Checks each batcher's `fromToken`, `toToken`, `vault`, each vault's `asset`, each wrapper's `underlying`, and the SDK preset's router. |
| `scripts/smoke-deposit.ts` | Mint, shield and a group deposit from Node with the same core module (`node()` relayer). |
| `scripts/watch-batch.ts` | Polls one batch's lifecycle events every 60 s (chain reads only). |
| `scripts/annotate-tx.ts` | Prints every persistent ACL grant of a transaction, with each handle named. |
| `scripts/follow-run.ts` | Rebuilds or extends a run log from the chain: adopts a join by hash and records its dispatch, settle or cancel, claim and recover transactions. |
| `scripts/reannotate.ts` | Rebuilds the grants, handle names and batch participant notes of a recorded run from the chain. |
| `scripts/refresh-copy.ts` | Re-applies the current wording of `src/core/copy.ts` to a recorded run (facts unchanged). |
| `scripts/run-table.ts` | Prints a recorded run as the Markdown table below. |

### Hosting

`pnpm build` writes a static site to `dist/` with relative asset paths, so it works at a domain root or under a GitHub Pages
sub-path. `.github/workflows/pages.yml` builds and deploys on push to `main` (enable Pages with "GitHub Actions" as the source).
GitHub Pages cannot set COOP/COEP headers, so `SharedArrayBuffer` is unavailable: the live mode then runs the FHE WASM on one thread
(`runtime: { singleThread: true }`, also the SDK's own fallback). The demo mode needs no FHE and no wallet.

## Environment variables

See [`.env.example`](.env.example): `VITE_SEPOLIA_RPC_URL`, `VITE_RELAYER_URL`, `VITE_FHE_SINGLE_THREAD`, `VITE_BASE` (browser);
`PRIVATE_KEY`, `WALLET_FILE`, `OUT`, `ACCOUNT` (Node scripts only). The relayer on Sepolia needs no API key.

## Versions and addresses

- `@zama-fhe/sdk` **3.9.2** and `@zama-fhe/react-sdk` **3.9.2** (npm `latest` on 2026-12-07; `beta` was 3.9.3-beta.1, `alpha` 4.0.0-alpha.13). The SDK repository was read at tag `v3.9.2`.
- Chain: Sepolia (11155111). FHE system contracts and the relayer (`https://relayer.testnet.zama.org`) come from the SDK's `sepolia` preset.

Sepolia staging deployment, from the [Contract Addresses](https://docs.zama.org/protocol/confidential-vault/reference/addresses) page, each checked on chain by `pnpm verify:addresses`:

| Contract | Address |
| --- | --- |
| Mock USDC (underlying, public `mint`) | `0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF` |
| cUSDC (confidential asset, `ConfidentialWrapper` proxy) | `0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639` |
| Vault router (`VaultBatcherConfidentialRouter`) | `0xD5BBFF95F3401aeC3B111664F6b72EdAe73814e8` |
| FHEVM ACL (from the SDK preset) | `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D` |
| **RWA Lending** (`bitwise-usdc-rwa-lending`) deposit batcher | `0x64D3E697543C03AA37639d671A46F521C3b0e6Fe` |
| RWA Lending redeem batcher | `0x6475e7D437eC86C0dB95F97b603998F712682c92` |
| RWA Lending cShare | `0xc8971a7ff76A16bB052F118d982985aF23325965` |
| RWA Lending ERC-4626 vault | `0x5461A9daA6392F8f99AC4825EE1254De00d36Ff0` |
| **Frontier** (`gauntlet-usdc-frontier`) deposit batcher | `0x6e4e16009438B869D73991b415C2de103d7F1a66` |
| Frontier redeem batcher | `0xDA5bF86A820cC74BFFadA78Fe8009932ced50F5d` |
| Frontier cShare | `0x44F5446cCE7A49553Ba1A0d115c9Bc5E69F21781` |
| Frontier ERC-4626 vault | `0xAbca19eaBB28E7Af4D4497916e3212E705Bbed59` |

## Transactions of our recorded run

The keepers' transactions are Multicall3 `aggregate3` batches that serve several vaults at once; the demo shows the inner call
for our batcher. Keeper addresses seen: `0xa90b53dd02b09eb978764ac136a6c59326bf78b7` (dispatch, and some claims) and
`0x974b27af6914f9a5976c777d840ff5f406f3f828` (callbacks, and some claims).

| # | Time (Sofia) | Step | Sent by | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 14:49:16 | Open the Earn screen | no transaction |  |
| 2 | 14:49:36 | Get test USDC | user | [`0x8f2d25d56878a2e808d7c52d9a4bb239dc4a5b76825345d7f6b2f03f45e482f3`](https://sepolia.etherscan.io/tx/0x8f2d25d56878a2e808d7c52d9a4bb239dc4a5b76825345d7f6b2f03f45e482f3) |
| 3 | 14:49:48 | Allow the private balance to take your USDC | user | [`0x19abc601835c0c8a56865618f9a23a282d7807228350c5a518647cf79788a78e`](https://sepolia.etherscan.io/tx/0x19abc601835c0c8a56865618f9a23a282d7807228350c5a518647cf79788a78e) |
| 4 | 14:50:12 | Move dollars into your private balance | user | [`0x5bcf777dccf6764b75d7b50cf5a27df7d686dbffede9d26a8ce182114b842174`](https://sepolia.etherscan.io/tx/0x5bcf777dccf6764b75d7b50cf5a27df7d686dbffede9d26a8ce182114b842174) |
| 5 | 14:50:23 | Allow this device to show your private amounts | user (EIP-712 signature, no transaction) |  |
| 6 | 14:51:18 | Show your private amounts | no transaction |  |
| 7 | 15:06:48 | Deposit into the vault, privately | user | [`0xbca1010197b4ff77fde887f9ba392d5de49b298104dd2a99e05437ee9cb27184`](https://sepolia.etherscan.io/tx/0xbca1010197b4ff77fde887f9ba392d5de49b298104dd2a99e05437ee9cb27184) |
| 8 | 15:06:48 to 16:03:00 | Waiting for the batch to close | (wait: 56 min 12 s) | |
| 9 | 16:03:00 | The group is sent to the vault (RWA Lending, your chosen vault) | keeper `0xa90b53dd…` | [`0x20a12717f9bf9a7fd6a29348381e050caa42f7e49ed88e9b1c4b754912d5c86e`](https://sepolia.etherscan.io/tx/0x20a12717f9bf9a7fd6a29348381e050caa42f7e49ed88e9b1c4b754912d5c86e) |
| 10 | 16:03:00 to 16:05:00 | Waiting for the total to be decrypted and settled | (wait: 2 min 0 s) | |
| 11 | 16:05:00 | The vault takes the group's deposit (RWA Lending, your chosen vault) | keeper `0x974b27af…` | [`0xbbefbdd6b9d44a26cfb3c79180004859d025eb70feaba99924e4abbb3e0ef674`](https://sepolia.etherscan.io/tx/0xbbefbdd6b9d44a26cfb3c79180004859d025eb70feaba99924e4abbb3e0ef674) |
| 12 | 16:05:00 | The group is sent to the vault (Frontier, decoy leg, encrypted zero) | keeper `0xa90b53dd…` | [`0x21f981bd023e603aed34affea3006ef95aee99675dff2411d6d4df607fb3b5b6`](https://sepolia.etherscan.io/tx/0x21f981bd023e603aed34affea3006ef95aee99675dff2411d6d4df607fb3b5b6) |
| 13 | 16:05:00 to 16:07:12 | Waiting for delivery | (wait: 2 min 12 s) | |
| 14 | 16:07:00 | An empty batch is canceled (Frontier, decoy leg, encrypted zero) | keeper `0x974b27af…` | [`0x85d5e3b3e8587c4b4504af0be0f0a346874f24f421aa3a19dd23e5e33b23742a`](https://sepolia.etherscan.io/tx/0x85d5e3b3e8587c4b4504af0be0f0a346874f24f421aa3a19dd23e5e33b23742a) |
| 15 | 16:07:12 | Your vault shares arrive (RWA Lending, your chosen vault) | keeper `0xa90b53dd…` | [`0xe185f99792807f75af44fbe916eb7b7e02db7eb89c7e62156ec8a7979fac2297`](https://sepolia.etherscan.io/tx/0xe185f99792807f75af44fbe916eb7b7e02db7eb89c7e62156ec8a7979fac2297) |
| 16 | 16:08:05 | Show your private amounts | no transaction |  |
| 17 | 16:08:36 | Allow the router to move your vault shares | user | [`0x57da9d57c21322bce3c044ac8775d21ebd04e313fbf6ab7240dcebe93af1cb20`](https://sepolia.etherscan.io/tx/0x57da9d57c21322bce3c044ac8775d21ebd04e313fbf6ab7240dcebe93af1cb20) |
| 18 | 16:08:48 | Allow the router to move your vault shares | user | [`0x693350c99f8772e03f4a3142a6299ae393b2ac083fc17dcae61246491adf0f9c`](https://sepolia.etherscan.io/tx/0x693350c99f8772e03f4a3142a6299ae393b2ac083fc17dcae61246491adf0f9c) |
| 19 | 16:09:00 | Withdraw from the vault, privately | user | [`0xf01b83d171c5ec0081711419a84e911475b31ad6ca4baed90616b0a349f40dfc`](https://sepolia.etherscan.io/tx/0xf01b83d171c5ec0081711419a84e911475b31ad6ca4baed90616b0a349f40dfc) |
| 20 | 16:09:00 to 17:03:00 | Waiting for the batch to close | (wait: 54 min 0 s) | |
| 21 | 17:03:00 | The withdrawal group is sent to the vault (RWA Lending, your chosen vault) | keeper `0xa90b53dd…` | [`0xbf455c20f06d4a75042410b202497808b8a1df256adb68ecc5c82d8a86653059`](https://sepolia.etherscan.io/tx/0xbf455c20f06d4a75042410b202497808b8a1df256adb68ecc5c82d8a86653059) |
| 22 | 17:03:00 to 17:05:00 | Waiting for the total to be decrypted and settled | (wait: 2 min 0 s) | |
| 23 | 17:05:00 | The vault pays out the withdrawal group (RWA Lending, your chosen vault) | keeper `0x974b27af…` | [`0xf024c9a716f82a0dc720b990546e7fe9107f678f4714cbbf53749b8bc7dcd828`](https://sepolia.etherscan.io/tx/0xf024c9a716f82a0dc720b990546e7fe9107f678f4714cbbf53749b8bc7dcd828) |
| 24 | 17:05:00 | The withdrawal group is sent to the vault (Frontier, decoy leg, encrypted zero) | keeper `0xa90b53dd…` | [`0xc550130d8617a76c710d274eb2da0a22710144ab7ba7abe3b8e3c90752c4422e`](https://sepolia.etherscan.io/tx/0xc550130d8617a76c710d274eb2da0a22710144ab7ba7abe3b8e3c90752c4422e) |
| 25 | 17:05:00 to 17:07:12 | Waiting for delivery | (wait: 2 min 12 s) | |
| 26 | 17:07:00 | An empty batch is canceled (Frontier, decoy leg, encrypted zero) | keeper `0x974b27af…` | [`0x7162b977f99aca0788586b44570d01b5f4c7a2113edc798add26a47cba3ecd7a`](https://sepolia.etherscan.io/tx/0x7162b977f99aca0788586b44570d01b5f4c7a2113edc798add26a47cba3ecd7a) |
| 27 | 17:07:12 | Your dollars arrive in your private balance (RWA Lending, your chosen vault) | keeper `0xa90b53dd…` | [`0xdc18c77aafea224ead0eef7c8121f171be76ba36ffadfb5fb49e27abadce7b95`](https://sepolia.etherscan.io/tx/0xdc18c77aafea224ead0eef7c8121f171be76ba36ffadfb5fb49e27abadce7b95) |
| 28 | 17:08:01 | Show your private amounts | no transaction |  |
| 29 | 17:08:24 | Move dollars back to your public balance | user | [`0x3179ff2851e874fcf0cfad1a14733002814b166dc987618eac593eb91dfeade2`](https://sepolia.etherscan.io/tx/0x3179ff2851e874fcf0cfad1a14733002814b166dc987618eac593eb91dfeade2) |
| 30 | 17:08:36 | Dollars are back in your public balance | user | [`0x65f4028b20c740cea0ed5dab24e17ae359e161d73d78011e9635450fc42e2c3f`](https://sepolia.etherscan.io/tx/0x65f4028b20c740cea0ed5dab24e17ae359e161d73d78011e9635450fc42e2c3f) |
| 31 | 17:09:10 | Show your private amounts | no transaction |  |

Before the recorded run, a smoke deposit from Node (`scripts/smoke-deposit.ts`, 5 USDC into Frontier) used the same account:
mint `0xdecd7eef23fec0f074fce0c850ee084e5f657d01c62d9cf759d1b5cd2164ea5e`, shield `0x4bf085fb502bc634b25ad29a786ec33cd5392e5db03dc01d3506e7c9f5edc9b7`,
group join `0x53681112cf1395bf48fdee05f1a7d21932d6ff6b18451523f10815b72f4b95c1` (batches #2111). That is why the account still
holds 5 cFrontier shares.

## Who can decrypt what (summary)

Every persistent grant below was read from the ACL contract's own events in our receipts (`scripts/annotate-tx.ts <hash>`
prints them); transient grants come from the verified contract source, because transient storage emits no event.
"User decryption" means: the account signs an EIP-712 permit naming the contract, the relayer forwards the request to the KMS,
and the KMS re-encrypts the value under the device's transport key only if **both the account and that contract** are allowed
on the handle in the ACL ([Zama ACL docs](https://docs.zama.org/protocol/solidity-guides/smart-contract/acl/acl_examples)).

| Encrypted value | Created in | Persistent grants (call, by) | Who can decrypt, how, when |
| --- | --- | --- | --- |
| Your cUSDC balance | each transfer, wrap, claim of cUSDC | user and cUSDC (`allow`, `allowThis` by cUSDC) | The user, by user decryption, any time after the transaction reaches the KMS (in our run a request 11 s after the shield was refused, one 66 s after succeeded). |
| Amount you shield | `wrap` | user and cUSDC | It is public anyway: the USDC transfer and the `Wrap` event show it. |
| Deposit total (encrypted input) | the user's device, bound to cUSDC and the user | none persistent; transient to cUSDC through input verification | Nobody decrypts it; it is consumed in the transfer. |
| Amount moved user to router | cUSDC `_transfer` inside `confidentialTransferAndCall`, before the router callback | user, router, cUSDC (`allow`/`allowThis` by cUSDC); the net amount (sent minus refund) is only transient to the user | The user. The router is a contract and never requests decryption. |
| Each leg amount (real or encrypted zero) | the user's device, bound to the router and the user | transient to the router (input verification), the batcher (router) and cUSDC (batcher); then the router-to-batcher transfer amount is persistent for router, batcher, cUSDC | No account. The real leg and the zero leg are indistinguishable ciphertexts. |
| Your position in each batch (both legs) | join (`_join`), claim, quit, recover | user and the batcher (`allow`, `allowThis` by the batcher) | The user, by user decryption with the batcher named in the permit. Decrypt both legs together. |
| Joined amount (in the `Joined` event) | join | user and the batcher; transient to the router | The user. |
| Batch total | each join, quit and recover | the batcher only (`allowThis`). For the first join of a batch the total is the same handle as the transferred amount, so router and cUSDC hold it too. | No account before dispatch (while cUSDC has no observers). At dispatch the input token burns it; the burned amount is a new handle with the same value, marked `makePubliclyDecryptable`, so from then on anyone can request it from the KMS. The keeper fetches it and puts the cleartext in the callback calldata, so it is public on chain. |
| Amount to send at claim | claim | transient to the share token (by the batcher) | Nobody; it becomes the transfer below. |
| Claimed shares (transfer amount) and your share balance | claim | user, batcher, share token | The user. The keeper who sent the claim gets no grant. If the payout rounds down to zero, the position keeps the deposit. |
| Unshield amount | `unwrap` | burned amount: user and cUSDC, plus `makePubliclyDecryptable` | Anyone, by public decryption: unshield amounts are public by design. |

Two caveats a partner's security review should know, both verified in source and on chain on 2026-12-07:

- cUSDC is Zama's upgradeable `ConfidentialWrapper`. Its owner can add **observers** that receive wildcard user-decryption
  delegation over every value cUSDC is allowed on (balances, transfer amounts including the router-to-batcher amount of each leg, and a batch total when it is still the first join's handle).
  `observers()` returns an empty list on Sepolia cUSDC and on mainnet cUSDC (`0xe978F22157048E5DB8E5d07971376e86671672B2`).
- On a quiet network the group decoy does not hide the chosen vault: a decoy batch that holds only encrypted zeros decrypts to a
  total of 0 and is **canceled**, which shows that the money went to the other vault. Our recorded run shows exactly this: the
  Frontier batch held only our encrypted zero and was canceled, while the RWA Lending batch had two participants (us with 10, and
  one other address, `0x86AE…dEdf`, that joined that vault directly) and settled a public total of 11. The same happened on the
  withdrawal: Frontier redeem batch canceled, RWA Lending redeem batch total 11 from the same two addresses. An observer learns that we chose RWA
  Lending, but not how the 11 splits between the two depositors. With real traffic both batches carry other users' deposits.
  This is the protocol's documented "lone depositor" limit, extended to the decoy legs.

Not verified: the source of the two cShare tokens (`0xc897…5965`, `0x44F5…1781`) is not published on Sourcify or Blockscout;
their grants above are taken from the ACL events, which do not depend on the source. Whether the KMS accepts ERC-1271 (contract)
signatures for user decryption was not checked; none of the contracts here has code that would request one.

## Repository map

- `src/core/`: framework-free logic shared by the app and the scripts. `zama.ts` (SDK config), `addresses.ts` (vault group),
  `flow.ts` (the Earn flows on the SDK), `annotate.ts` (ACL grants from a receipt), `lifecycle.ts` (batch events), `copy.ts`
  (user and partner wording, transient grants from the source), `recorder.ts` and `runlog.ts` (the run log format).
- `src/live/`: the live Earn screen (ZamaProvider, `useOpenBatches`, `useBatch`, signers).
- `src/demo/`: the replay. It imports no SDK code, so the demo bundle loads no FHE.
- `scripts/`: the Node scripts above.
