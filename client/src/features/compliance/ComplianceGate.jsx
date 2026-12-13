import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function ComplianceGate() {
  const { user } = useAuth();
  const key = `budgetbrain-compliance-v2:${user._id}`;
  const [accepted, setAccepted] = useState(() => localStorage.getItem(key) ? key : null);
  const dialog = useRef(null);
  const open = accepted !== key;

  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    node.showModal();
    return () => node.close();
  }, [open]);

  if (!open) return null;

  const accept = () => {
    localStorage.setItem(key, new Date().toISOString());
    setAccepted(key);
  };

  return (
    <dialog ref={dialog} className="consent-card" aria-labelledby="consent-title" onCancel={(event) => event.preventDefault()}>
      <p className="eyebrow">Before you continue</p>
      <h2 id="consent-title">Check your spending estimate.</h2>
      <p>BudgetBrain uses the information you provide. Compare it with your bank balance and upcoming bills.</p>
      <ul>
        <li>AI explanations are optional. You can enable them in Settings.</li>
        <li>Keep account numbers, passwords and identity documents out of uploads and messages.</li>
        <li>Review any AI suggestions before acting.</li>
      </ul>
      <p className="consent-links">
        Read the <Link target="_blank" rel="noopener noreferrer" to="/privacy">privacy notice</Link> and <Link target="_blank" rel="noopener noreferrer" to="/terms">terms</Link>.
      </p>
      <button className="primary-button" type="button" onClick={accept}>I understand and want to continue</button>
    </dialog>
  );
}
