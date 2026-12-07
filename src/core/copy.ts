import type { StepKind } from "./runlog";

/**
 * The words for each step: what the wallet tells its users, what Zama's technical voice tells the
 * partner, and the transient ACL grants the verified contract source makes (transient grants live
 * in EIP-1153 transient storage and emit no event, so they cannot be read from the receipt).
 *
 * Sources: DepositVaultBatcherConfidential / RedeemVaultBatcherConfidential / VaultBatcherConfidential,
 * OpenZeppelin BatcherConfidential 0.5.3, VaultBatcherConfidentialRouter (Sourcify full match on
 * Sepolia), Zama ConfidentialWrapper (cUSDC implementation, Sourcify exact match).
 */
export interface StepCopy {
  title: string;
  userText: string;
  partnerText: string;
  transient?: { handle: string; grantee: string; by: string; why: string }[];
  whoCanDecrypt?: string[];
}

export const COPY: Record<StepKind, StepCopy> = {
  connect: {
    title: "Open the Earn screen",
    userText: "Your wallet holds your key on this device. Earn is a screen inside the wallet, nothing leaves your device until you confirm an action.",
    partnerText:
      "The wallet builds one ZamaSDK instance from the user's own signer (viem WalletClient). In embedded mode the key lives in the wallet's storage, which is how a self-custodial wallet signs. In injected mode the same code runs against any EIP-1193 provider.",
  },
  mint: {
    title: "Get test USDC",
    userText: "On the test network we create some test dollars for you. On mainnet this is the USDC you already hold.",
    partnerText:
      "The user calls mint(user, amount) on the Sepolia mock USDC (public ERC-20 with a public mint). Everything here is public: sender, receiver and amount.",
    whoCanDecrypt: ["Nothing is encrypted yet. Everyone can see the amount."],
  },
  approve: {
    title: "Allow the private balance to take your USDC",
    userText: "A one-time permission so your private balance can take the dollars you choose to make private.",
    partnerText:
      "WrappedToken.shield() picked the approve + wrap path because the mock USDC does not implement ERC-1363. The user calls approve(cUSDC, amount) on USDC. Public.",
    whoCanDecrypt: ["Nothing is encrypted. The allowance is public."],
  },
  shield: {
    title: "Move dollars into your private balance",
    userText:
      "Your dollars move into your private balance. This move itself is visible, like any normal transfer. From now on, what you hold and what you do with it is hidden.",
    partnerText:
      "The user calls cUSDC.wrap(user, amount). The wrapper pulls the public USDC and mints the same amount as an encrypted euint64 (FHE.asEuint64 of a public number). The minted amount is public in the Wrap event; the resulting balance is a ciphertext handle. Shielding right before depositing shows an upper bound of the deposit, so the wallet should encourage holding a standing private balance.",
    transient: [
      { handle: "minted amount", grantee: "You (msg.sender of wrap)", by: "cUSDC", why: "ERC7984ERC20Wrapper.wrap returns the minted handle to the caller with FHE.allowTransient." },
    ],
    whoCanDecrypt: [
      "Your cUSDC balance is allowed to you (FHE.allow) and to the cUSDC contract (FHE.allowThis). You can decrypt it with a user-decryption permit that names cUSDC.",
      "The shielded amount itself is public: it is the USDC transfer and the Wrap event.",
      "cUSDC can add 'observers' with wildcard user-decryption rights over values cUSDC is allowed on (ConfidentialWrapper.addObserver, owner only). observers() is empty on Sepolia and on mainnet cUSDC as of 2026-12-07.",
    ],
  },
  permit: {
    title: "Allow this device to show your private amounts",
    userText:
      "You sign a message (no transaction, no fee) so this device can show you your private amounts for the next days. Nobody else gains access.",
    partnerText:
      "The SDK generates a transport key pair (ML-KEM) in the wallet's storage and asks the user to sign an EIP-712 permit that names the contracts it covers, a start time and a duration in days. The permit gives nothing on-chain. It lets the relayer ask the KMS to re-encrypt, under the transport public key, only those handles on which both the user and the named contract are allowed in the ACL.",
    whoCanDecrypt: ["No new access. The permit only lets this device ask for values the ACL already allows to the user."],
  },
  decrypt: {
    title: "Show your private amounts",
    userText: "Your device shows you your private amounts. Only you see them.",
    partnerText:
      "User decryption: the SDK sends the handles, the signed permit and the transport public key to the relayer. The relayer forwards the request to the Zama KMS, which checks the ACL (the user and the contract must both be allowed on each handle) and returns the values re-encrypted under the transport key. The SDK decrypts them locally. The relayer only sees ciphertexts; the KMS is a threshold system, so no single KMS party learns the cleartext.",
  },
  deposit: {
    title: "Deposit into the vault, privately",
    userText:
      "Your deposit joins this hour's group of deposits. The amount is hidden, and so is which of our vaults you picked: every deposit from this wallet looks the same on-chain. Your money is now queued, not yet earning. It starts earning when the group is sent to the vault, at most about an hour from now.",
    partnerText:
      "One transaction from the user: cUSDC.confidentialTransferAndCall(router, total, proof, data). The SDK encrypted the total for cUSDC and one amount per vault of the group for the router: the chosen vault's amount and an encrypted zero for the other (decoy leg). The router verifies every leg against the user (verifyInput with the user as the owner), and joins each deposit batcher with its leg through batcher.join(user, leg). It then sweeps any remainder back to the user.",
    transient: [
      { handle: "total (encrypted input)", grantee: "cUSDC", by: "FHEVM input verification", why: "FHE.fromExternal(total, proof) inside cUSDC verifies the proof and makes the handle usable by cUSDC for this transaction." },
      { handle: "each leg amount (encrypted input)", grantee: "Vault router", by: "FHEVM executor verifyInput", why: "_verifyAllocation binds each leg to the user who encrypted it." },
      { handle: "each leg amount", grantee: "Deposit batcher of that leg", by: "Vault router", why: "_joinThroughBatcher: FHE.allowTransient(amount, batcher), then setOperator(batcher, now) on cUSDC so the batcher can pull it." },
      { handle: "each leg amount", grantee: "cUSDC", by: "Deposit batcher", why: "join(): FHE.allowTransient(amount, fromToken) so cUSDC accepts the handle in confidentialTransferFrom." },
      { handle: "amount received by each batcher", grantee: "Deposit batcher of that leg", by: "cUSDC", why: "confidentialTransferFrom returns the transferred handle to its caller (FHE.allowTransient(transferred, msg.sender))." },
      { handle: "joined amount", grantee: "Vault router", by: "Deposit batcher", why: "join() returns the joined handle to its caller." },
      { handle: "net amount of the transfer (sent minus refund)", grantee: "You (msg.sender)", by: "cUSDC", why: "confidentialTransferAndCall returns it with FHE.allowTransient only; you keep persistent rights on the sent amount and the refund." },
    ],
    whoCanDecrypt: [
      "You: your position in each batch (both legs, the zero included), the joined amounts, your new cUSDC balance and the amount you sent. Decrypt both legs together, so the relayer cannot tell which vault you care about.",
      "Each batch total is allowed only to contracts: its batcher (FHE.allowThis), and when a join is the first of its batch the total is the same handle as the transferred amount, so the router and cUSDC hold it too. No account is allowed on it. While cUSDC has no observers (none on 2026-12-07), nobody can user-decrypt it before dispatch.",
      "The router, the batchers and cUSDC hold persistent grants because every ERC-7984 transfer allows both parties and the token (_update). Only the batcher uses its grants later. Contracts do not request decryption; the only decryption triggered here is the batch total, at dispatch.",
      "The keeper gains no access. cUSDC's owner could add observers with wildcard decryption rights over values cUSDC is allowed on; observers() is empty today.",
    ],
  },
  wait: {
    title: "Waiting for the batch",
    userText: "Your deposit waits with the others. You can cancel and get it back while it waits.",
    partnerText:
      "Each Sepolia batcher pins a minimum batch age of 3480 s (58 min) per batch. Before that, dispatchBatch() reverts with BatchTooYoung. The keeper dispatches each batch as soon as it is old enough.",
  },
  dispatch: {
    title: "The group is sent to the vault",
    userText: "The group's total is being converted. Only the total of the group becomes visible, never your part of it.",
    partnerText:
      "The protocol's operator service (the keeper; the call is permissionless) calls dispatchBatch() on the batcher, batched with other batchers' calls in one Multicall3 transaction. The batcher passes the encrypted batch total to unwrap(batcher, batcher, total, emptyProof) on its input token, which burns it; the burned amount is a new handle with the same value, and the token calls FHE.makePubliclyDecryptable on it. The next batch opens in the same transaction.",
    transient: [{ handle: "batch total", grantee: "the batcher's input token (cUSDC for a deposit, cShare for a withdrawal)", by: "Batcher", why: "dispatchBatch: FHE.allowTransient(amountToUnwrap, fromToken) so the wrapper can burn it." }],
    whoCanDecrypt: [
      "Anyone can now request the public decryption of the burned amount, a new handle equal to the batch total, through the relayer and the KMS (the token marked it with FHE.makePubliclyDecryptable).",
      "Individual positions stay encrypted: only each depositor can decrypt their own.",
    ],
  },
  finalize: {
    title: "The vault takes the group's deposit",
    userText: "The vault accepted the group's deposit at one price for everyone. Your share is ready.",
    partnerText:
      "The keeper fetched the public decryption of the batch total (cleartext and KMS signatures) from the relayer and called dispatchBatchCallback(batchId, cleartext, proof). The batcher verifies the KMS proof through cUSDC.finalizeUnwrap, deposits the USDC into the ERC-4626 vault, wraps the received shares into the confidential share token, and freezes the exchange rate (6 decimals).",
    whoCanDecrypt: ["The batch total is public in this transaction's calldata. The exchange rate is public. Positions stay encrypted."],
  },
  cancel: {
    title: "An empty batch is canceled",
    userText: "This part of your deposit held nothing, so there was nothing to send to that vault.",
    partnerText:
      "The batch total decrypted to 0, so dispatchBatchCallback canceled the batch (BatcherConfidential cancels an empty aggregate). This is the decoy leg's batch: it held only encrypted zeros.",
    whoCanDecrypt: ["The total (0) is public. On a busy network the decoy batch would hold other users' deposits and would not cancel."],
  },
  claim: {
    title: "Your vault shares arrive",
    userText: "Your share of the vault is now in your private balance. The keeper delivered it for you, at no cost to you.",
    partnerText:
      "claim(batchId, user) is permissionless and always pays the account named, so the keeper delivers it. The batcher computes deposit x rate / 10^6 on the encrypted position and sends that many confidential shares to the user with toToken.confidentialTransfer. If the transfer is non-zero the position is reset to an encrypted zero; if the payout rounded down to zero, the position keeps the deposit.",
    transient: [{ handle: "amount to send", grantee: "the batcher's output token (cShare for a deposit, cUSDC for a withdrawal)", by: "Batcher", why: "_claim: FHE.allowTransient(amountToSend, toToken) before confidentialTransfer." }],
    whoCanDecrypt: [
      "You: your new confidential share balance, the claimed amount and your reset position.",
      "The keeper who sent the claim gains no access to any of them.",
    ],
  },
  recover: {
    title: "The empty part is returned",
    userText: "The empty part of your deposit is returned to you. Nothing to do on your side.",
    partnerText:
      "recover(batchId, user) is permissionless on a canceled batch and refunds the account named. It transfers the user's position (an encrypted zero) back in cUSDC.",
    whoCanDecrypt: ["You: the refunded amount and your reset position."],
  },
  quit: {
    title: "Cancel and take the deposit back",
    userText: "You canceled. Your deposit is back in your private balance.",
    partnerText: "quit(batchId) refunds the sender's own position from a pending or canceled batch. After a group join, quit every leg, or the quit shows which vault was chosen.",
  },
  "operator-approval": {
    title: "Allow the router to move your vault shares",
    userText: "A one-time permission, valid for a year, so the wallet can take your vault shares out in one step.",
    partnerText:
      "A group redemption goes through the router's pull path: each vault has its own share token, so the router pulls each leg itself. The user calls setOperator(router, until) on each confidential share token it has not approved yet, valid 365 days. The router can only pull for a join its holder sends, under an encryption proof bound to that holder.",
    whoCanDecrypt: ["No encrypted value is created. The approval and its expiry are public."],
  },
  redeem: {
    title: "Withdraw from the vault, privately",
    userText:
      "Your withdrawal joins this hour's group of withdrawals. How much you withdraw and from which vault stay hidden. The dollars arrive in your private balance after the group is processed, about an hour.",
    partnerText:
      "One transaction from the user: router.join(legs, proof). Each leg names a redeem batcher, its share token and an encrypted amount (the real share amount for the chosen vault, an encrypted zero for the other). For each leg the router verifies the amount as the user's own input, pulls it from the user with confidentialTransferFrom, joins the redeem batcher for the user and sweeps the remainder back.",
    transient: [
      { handle: "each leg amount (encrypted input)", grantee: "Vault router", by: "FHEVM executor verifyInput", why: "_verifyAllocation binds the leg to the user." },
      { handle: "each leg amount", grantee: "share token of that leg", by: "Vault router", why: "join(): FHE.allowTransient(amount, token) before confidentialTransferFrom(user, router, amount)." },
      { handle: "each leg amount", grantee: "Redeem batcher of that leg", by: "Vault router", why: "_joinThroughBatcher: FHE.allowTransient(amount, batcher)." },
      { handle: "each leg amount", grantee: "share token of that leg", by: "Redeem batcher", why: "join(): FHE.allowTransient(amount, fromToken) before pulling it from the router." },
      { handle: "amount received by each batcher", grantee: "Redeem batcher of that leg", by: "share token", why: "confidentialTransferFrom returns the transferred handle to its caller (inferred: cShare source unpublished; standard ERC-7984 behaviour)." },
      { handle: "joined amount", grantee: "Vault router", by: "Redeem batcher", why: "join() returns the joined handle to its caller." },
    ],
    whoCanDecrypt: [
      "You: your position in each redeem batch (both legs), the joined amounts and your share balances.",
      "Each redeem batch total is allowed to its batcher; after the first join of a batch it is also the router-to-batcher transfer handle, so the router and the share token hold it too. No account is allowed on it before dispatch.",
    ],
  },
  "unshield-request": {
    title: "Move dollars back to your public balance",
    userText: "You asked to move dollars from your private balance back to your normal balance. This amount becomes visible, like a normal transfer.",
    partnerText:
      "WrappedToken.unshield() sends cUSDC.unwrap(user, user, encryptedAmount, proof). The wrapper burns the amount and calls FHE.makePubliclyDecryptable on the burned handle. The SDK then waits for the public decryption.",
    whoCanDecrypt: ["Anyone can request the public decryption of the burned amount: unshield amounts are public by design."],
  },
  "unshield-finalize": {
    title: "Dollars are back in your public balance",
    userText: "The dollars are back in your normal balance.",
    partnerText:
      "The SDK fetched the public decryption (cleartext and KMS proof) and sent cUSDC.finalizeUnwrap(requestId, cleartext, proof). The wrapper verifies the proof with FHE.checkSignatures and transfers the public USDC.",
    whoCanDecrypt: ["The amount is public in the calldata and in the UnwrapFinalized event."],
  },
};

/** Wording for the lifecycle steps of a redeem batch (shares in, cUSDC out). */
export const REDEEM_COPY: Partial<Record<StepKind, Partial<StepCopy>>> = {
  dispatch: {
    title: "The withdrawal group is sent to the vault",
    userText: "This hour's withdrawals are being processed together. Only the group's total becomes visible.",
    partnerText:
      "The keeper calls dispatchBatch() on the redeem batcher. The batcher hands the encrypted total of shares to the share token's unwrap, which burns it and marks it publicly decryptable. The next redeem batch opens.",
  },
  finalize: {
    title: "The vault pays out the withdrawal group",
    userText: "The vault paid out the group at one price for everyone. Your dollars are ready.",
    partnerText:
      "The keeper submitted the public decryption of the share total with its KMS proof (dispatchBatchCallback). The redeem batcher redeems the shares from the ERC-4626 vault, wraps the USDC it receives into cUSDC and freezes the exchange rate (cUSDC units per share unit, scaled by 10^6).",
  },
  claim: {
    title: "Your dollars arrive in your private balance",
    userText: "Your dollars are back in your private balance. The keeper delivered them for you, at no cost to you.",
    partnerText:
      "claim(batchId, user) on the redeem batcher computes position x rate / 10^6 on the encrypted position and sends that much cUSDC to the user with confidentialTransfer. Among accounts, only the user can decrypt the amount (and cUSDC observers, of which there are none today).",
    whoCanDecrypt: ["You: your new cUSDC balance, the claimed amount and your reset position.", "The keeper who sent the claim gains no access."],
  },
};
