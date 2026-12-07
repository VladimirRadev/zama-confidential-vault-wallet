/** The whole run's access map in one table: the same content as the README section "Who can decrypt what". */
const ROWS: [string, string, string][] = [
  ["Your cUSDC balance", "you and cUSDC (FHE.allow / allowThis, by cUSDC)", "You, by user decryption, once the grant reached the KMS (11 s was too early in our run, 66 s was fine)."],
  ["Amount you shield or unshield", "you and cUSDC; an unshield is also made publicly decryptable", "Public by design: the USDC transfer shows it."],
  ["Deposit total and leg amounts (encrypted inputs)", "transient only: cUSDC, router, batchers (input verification and FHE.allowTransient)", "Nobody. The real leg and the zero leg are indistinguishable ciphertexts."],
  ["Amounts moved user to router, router to each batcher", "the two parties and the token (by cUSDC)", "You, for your transfer. Contracts do not decrypt."],
  ["Your position in each batch (both legs)", "you and the batcher (by the batcher)", "You, by user decryption with the batcher named in the permit. Decrypt both legs together."],
  ["Batch total", "the batcher only (allowThis); for the first join of a batch the same handle as the transferred amount", "No account before dispatch (while cUSDC has no observers). At dispatch the token burns it and marks the burned amount, a new handle with the same value, publicly decryptable; the keeper puts the cleartext on chain."],
  ["Claimed shares or dollars, your share balance", "you, the batcher, the token", "You. The keeper that sent the claim gets no grant."],
];

export function AccessSummary() {
  return (
    <details className="card">
      <summary>
        <b>Access map of the whole run</b> (who can decrypt what, and why)
      </summary>
      <table className="tbl small">
        <thead>
          <tr>
            <th>Encrypted value</th>
            <th>Persistent grants</th>
            <th>Who can decrypt it</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([a, b, c]) => (
            <tr key={a}>
              <td>{a}</td>
              <td>{b}</td>
              <td>{c}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        Caveats: cUSDC's owner can add observers with wildcard decryption rights over values cUSDC is allowed on (none today, on
        Sepolia and mainnet). On a quiet network a batch with one depositor reveals that depositor's amount, and an empty decoy batch is
        canceled, which reveals the chosen vault. In our run the Frontier decoy batch was canceled (total 0), while the RWA Lending batch
        settled a total of 11 from two depositors (us with 10 and one other address), so the split stayed private.
      </p>
    </details>
  );
}
