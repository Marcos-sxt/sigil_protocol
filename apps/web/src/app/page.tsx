import { FirstRevelation } from "@/components/opening/FirstRevelation";
import { MasqueradeExperience } from "@/components/MasqueradeExperience";
import { CONTRACTS, TESTNET_CONFIG } from "@/lib/config/contracts";

export default function HomePage() {
  return (
    <main id="top">
      <FirstRevelation />

      <header className="site-header">
        <div className="container site-header-inner">
          <a href="#top" className="brand-lockup" aria-label="Masquerade home">
            <img src="/icon.svg" alt="" width={26} height={26} />
            <span className="wordmark">MASQUERADE</span>
          </a>
          <nav className="header-nav" aria-label="Primary navigation">
            <a href="#admission-interior">Admission</a>
            <a
              href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.eligibilityGate}`}
              target="_blank"
              rel="noreferrer"
            >
              EligibilityGate
            </a>
          </nav>
        </div>
      </header>

      <MasqueradeExperience />

      <footer className="site-footer">
        <div className="container footer-grid">
          <div style={{ display: "grid", gap: "0.35rem" }}>
            <span className="wordmark">MASQUERADE</span>
            <p className="footer-note">
              Dual-eligibility admission on Stellar Testnet. Synthetic demonstration identities;
              fee-paying transaction accounts remain public on-ledger.
            </p>
          </div>
          <div className="footer-links">
            <a
              href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.verifier}`}
              target="_blank"
              rel="noreferrer"
            >
              Verifier
            </a>
            <a
              href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.nftDemo}`}
              target="_blank"
              rel="noreferrer"
            >
              Platinum NFT
            </a>
            <a
              href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.eligibilityGate}`}
              target="_blank"
              rel="noreferrer"
            >
              EligibilityGate
            </a>
          </div>
        </div>
      </footer>
    </main>
  );
}
