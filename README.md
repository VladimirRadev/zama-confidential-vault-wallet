# Larkspur Wallet Earn: private stablecoin yield on Zama confidential vaults

- **Hosted app (live + demo replay):** _HOSTED_URL_ (demo replay: _HOSTED_URL_/#/demo)
- **Video walkthrough (6 to 8 min):** _VIDEO_URL_

Larkspur Wallet is a **fictional** self-custodial wallet. This repository is its "Earn" screen: a user moves USDC into a private
balance, deposits it into a yield vault through Zama's Confidential Vault protocol, follows the hourly batch until the vault
shares arrive, and withdraws again through a redeem batch. It runs on Sepolia against the protocol's staging deployment, with the
Zama SDK from npm (`@zama-fhe/sdk@3.9.2`, `@zama-fhe/react-sdk@3.9.2`, the `latest` dist-tag on 2026-12-07).

_RUN_SUMMARY_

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

_RUN_TXS_

## Who can decrypt what (summary)

_ACL_SUMMARY_

## Repository map

- `src/core/`: framework-free logic shared by the app and the scripts. `zama.ts` (SDK config), `addresses.ts` (vault group),
  `flow.ts` (the Earn flows on the SDK), `annotate.ts` (ACL grants from a receipt), `lifecycle.ts` (batch events), `copy.ts`
  (user and partner wording, transient grants from the source), `recorder.ts` and `runlog.ts` (the run log format).
- `src/live/`: the live Earn screen (ZamaProvider, `useOpenBatches`, `useBatch`, signers).
- `src/demo/`: the replay. It imports no SDK code, so the demo bundle loads no FHE.
- `scripts/`: the Node scripts above.
