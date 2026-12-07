import { lazy, Suspense } from "react";
import { HashRouter, Link, NavLink, Route, Routes } from "react-router-dom";
import { PartnerModeProvider, PartnerToggle } from "./ui/partner-mode";
import { DemoPage } from "./demo/DemoPage";

// The live page pulls in the Zama SDK and its FHE WASM; the demo needs neither, so load it lazily.
const LivePage = lazy(() => import("./live/LivePage"));

export function App() {
  return (
    <PartnerModeProvider>
      <HashRouter>
        <header className="topbar">
          <Link to="/" className="brand">
            <span className="logo" aria-hidden>
              ✿
            </span>
            Larkspur Wallet <span className="muted">Earn</span>
          </Link>
          <nav>
            <NavLink to="/demo">Demo replay</NavLink>
            <NavLink to="/live">Live on Sepolia</NavLink>
          </nav>
          <PartnerToggle />
        </header>
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route
              path="/live"
              element={
                <Suspense fallback={<p className="card">Loading the wallet…</p>}>
                  <LivePage />
                </Suspense>
              }
            />
          </Routes>
        </main>
        <footer className="footer">
          Larkspur Wallet is a fictional partner, built for a Zama take-home challenge. Sepolia testnet only. Vault names are the
          public Sepolia staging deployments listed in the Zama Confidential Vault docs.
        </footer>
      </HashRouter>
    </PartnerModeProvider>
  );
}

function Home() {
  return (
    <div className="home">
      <section className="hero card">
        <h1>Earn on your dollars, privately</h1>
        <p>
          Larkspur is a self-custodial wallet. Its Earn screen puts your USDC into yield vaults through Zama confidential vaults:
          how much you deposit, and which vault you pick, stay private.
        </p>
        <div className="row">
          <Link className="btn primary" to="/demo">
            Watch our recorded Sepolia run
          </Link>
          <Link className="btn" to="/live">
            Try it live on Sepolia
          </Link>
        </div>
      </section>
      <section className="grid2">
        <div className="card">
          <h3>Demo replay</h3>
          <p>
            Replays our own Sepolia run step by step from the recorded data: every transaction links to Etherscan, every wait shows
            its real duration, and every step says who sent it, who was granted access to each encrypted value, and who can decrypt
            it. No wallet needed.
          </p>
        </div>
        <div className="card">
          <h3>Live on Sepolia</h3>
          <p>
            Uses the real Zama SDK (<code>@zama-fhe/sdk@3.9.2</code>) against the Sepolia staging vaults. Sign with an embedded test
            key (how the wallet itself signs) or with a browser wallet such as MetaMask. Your run is recorded the same way and can be
            exported.
          </p>
        </div>
      </section>
    </div>
  );
}
