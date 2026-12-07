import { useMemo, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZamaProvider } from "@zama-fhe/react-sdk";
import { IndexedDBStorage, indexedDBStorage } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";
import { createZamaConfig } from "../core/zama";
import { decryptListener } from "../core/sdk-events";
import type { DecryptLogEntry } from "../core/flow";
import {
  RPC_URL,
  createEmbeddedKey,
  embeddedSigner,
  hasInjected,
  importEmbeddedKey,
  injectedSigner,
  storedEmbeddedKey,
  type Signer,
} from "./wallet";
import { EarnScreen } from "./EarnScreen";

const queryClient = new QueryClient();
const permitStorage = new IndexedDBStorage("LarkspurPermits");

/**
 * GitHub Pages cannot send COOP/COEP headers, so SharedArrayBuffer is unavailable and the FHE
 * WASM must run on one thread. The SDK falls back on its own; we also set it explicitly.
 */
const singleThread = import.meta.env.VITE_FHE_SINGLE_THREAD === "true" || !globalThis.crossOriginIsolated;

export default function LivePage() {
  const [signer, setSigner] = useState<Signer | null>(() => {
    const k = storedEmbeddedKey();
    return k ? embeddedSigner(k) : null;
  });

  if (!signer) return <WalletSetup onReady={setSigner} />;
  return <Connected key={signer.account} signer={signer} onDisconnect={() => setSigner(null)} />;
}

function Connected({ signer, onDisconnect }: { signer: Signer; onDisconnect: () => void }) {
  const decryptSink = useMemo<DecryptLogEntry[]>(() => [], []);
  const config = useMemo(
    () =>
      createZamaConfig({
        publicClient: signer.publicClient,
        walletClient: signer.walletClient,
        relayer: web(),
        relayerUrl: import.meta.env.VITE_RELAYER_URL || undefined,
        rpcUrl: RPC_URL,
        storage: indexedDBStorage,
        permitStorage,
        onEvent: decryptListener(decryptSink),
        singleThread,
      }),
    [signer, decryptSink],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ZamaProvider config={config}>
        <EarnScreen signer={signer} decryptSink={decryptSink} onDisconnect={onDisconnect} singleThread={singleThread} />
      </ZamaProvider>
    </QueryClientProvider>
  );
}

function WalletSetup({ onReady }: { onReady: (s: Signer) => void }) {
  const [importing, setImporting] = useState(false);
  const [keyText, setKeyText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="setup grid2">
      <section className="card">
        <h2>Embedded wallet</h2>
        <p>
          The way Larkspur itself signs: the key lives in the wallet on this device. <b>Testnet only.</b> Here the key is kept in this
          browser's local storage, which is not how a production wallet stores keys.
        </p>
        <div className="row">
          <button className="btn primary" onClick={() => onReady(embeddedSigner(createEmbeddedKey()))}>
            Create a new test wallet
          </button>
          <button className="btn" onClick={() => setImporting((v) => !v)}>
            Import a test key
          </button>
        </div>
        {importing && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const k = importEmbeddedKey(keyText);
                setKeyText("");
                onReady(embeddedSigner(k));
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <input
              id="import-key"
              type="password"
              autoComplete="off"
              placeholder="0x… Sepolia test key (never a real one)"
              value={keyText}
              onChange={(e) => setKeyText(e.target.value)}
            />
            <button className="btn" type="submit" id="import-key-submit">
              Use this key
            </button>
          </form>
        )}
        <p className="muted small">A new wallet needs a little Sepolia ETH for gas (about 0.01 ETH for a full deposit and withdrawal).</p>
      </section>
      <section className="card">
        <h2>Browser wallet</h2>
        <p>Use MetaMask or any EIP-1193 wallet on Sepolia. The same code path runs; every action asks your wallet to confirm.</p>
        <button
          className="btn"
          disabled={!hasInjected()}
          onClick={() =>
            injectedSigner()
              .then(onReady)
              .catch((e: Error) => setError(e.message))
          }
        >
          {hasInjected() ? "Connect browser wallet" : "No browser wallet detected"}
        </button>
      </section>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
