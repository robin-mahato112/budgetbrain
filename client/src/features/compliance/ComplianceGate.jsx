import { useState } from 'react';
import { Link } from 'react-router-dom';

const CONSENT_KEY = 'budgetbrain-compliance-v1';

export default function ComplianceGate() {
  const [open, setOpen] = useState(() => !localStorage.getItem(CONSENT_KEY));

  if (!open) return null;

  const accept = () => {
    localStorage.setItem(CONSENT_KEY, new Date().toISOString());
    setOpen(false);
  };

  return (
    <div className="consent-backdrop" role="presentation">
      <section className="consent-card" role="dialog" aria-modal="true" aria-labelledby="consent-title">
        <p className="eyebrow">Before you continue</p>
        <h2 id="consent-title">Money decisions deserve a human check.</h2>
        <p>
          BudgetBrain is a payday-aware spending safety tool. Your entered balance and protected
          costs determine the estimate, not AI. It is not financial advice or a bank connection.
        </p>
        <ul>
          <li>Optional AI-assisted entry sends submitted text or documents to the configured provider. Review every result.</li>
          <li>Do not enter account numbers, passwords or identity documents.</li>
          <li>Verify important decisions with an appropriately licensed professional.</li>
        </ul>
        <p className="consent-links">
          Read the <Link to="/privacy">privacy notice</Link> and <Link to="/terms">terms</Link>.
        </p>
        <button className="primary-button" type="button" onClick={accept}>
          I understand and want to continue
        </button>
      </section>
    </div>
  );
}
