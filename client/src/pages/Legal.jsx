import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

const privacy = [
  ['Your workspace', 'BudgetBrain stores your name, email address, password hash, preferences, plans, transactions and financial records on the application server. Its database also holds chat history and usage counts. Your browser keeps a session token, theme and acknowledgement of the budgeting notice. Sign out on shared devices.'],
  ['Bank connections', 'Demo Bank uses sample records. If you choose a live connection, BudgetBrain shares your verified email with Basiq and opens its hosted consent page. BudgetBrain stores provider identifiers, a balance snapshot and imported bank transactions. Only enter bank credentials on the authorised provider flow. Disconnecting requests deletion of the linked user at Basiq and removes the linked records from this app.'],
  ['Documents', 'The application processes uploads on the server to produce editable previews. Pending previews contain extracted values and file details. They expire after 24 hours. Confirmed transactions stay in your ledger until you delete them. Do not upload identity documents or unrelated personal information.'],
  ['Optional AI', 'AI explanations start switched off. If enabled, requesting an explanation sends financial summaries to Groq. For a purchase check, this includes the price, available balance, planned totals and resulting shortfall or surplus. Purchase descriptions and merchant names stay out of these explanations. Chat requests can also include text you enter. Keep account numbers and other secrets out of messages. You can turn off future requests in AI Settings and clear stored chats in Data & Privacy.'],
  ['Email and service operations', 'When configured, Resend receives your email address and a one-time link for account verification or password recovery. The server logs requests and errors for operations. The operator may also enable error monitoring.'],
  ['Your choices', 'Settings lets you export records, clear financial data, delete pending previews, clear chats or delete the account. Quota counts remain when you clear chats. An export saved to your device remains there after account deletion. For additional privacy questions, contact the operator of this deployment.'],
];
const terms = [
  ['Using this workspace', 'Use BudgetBrain only for accounts and data you are authorised to manage. Keep your password private and sign out when finished. You are responsible for checking imported records, authorising linked services and reviewing changes before saving.'],
  ['Estimates and forecasts', 'BudgetBrain provides educational budgeting estimates. Figures depend on the records, pay dates, balances and assumptions you supply. Check them against actual banking records. Income, pay timing and future costs may change.'],
  ['Optional services', 'Bank connections, email and AI features depend on service configuration and provider availability. AI can make mistakes. Review any suggestions before acting. BudgetBrain does not provide personalised investment, legal, tax or credit advice.'],
  ['Managing data', 'You can export your records from Settings. Check that your copy opens before deleting data. Deleting an account removes the workspace and its associated records from the app.'],
];

const devicePrivacy = [
  ['Where your records live', 'This version keeps one encrypted personal budget in this browser. Its passphrase unlocks it here. No email, banking credentials or online account are needed. The sample budget is temporary and separate. The app saves your theme on this device.'],
  ['Questions and uploads', 'The budget calculator, AI coach, CSV imports and document previews run on this device. The app does not send your records or questions to an AI provider. The hosting service receives ordinary page and asset requests. Never include bank logins, account numbers or identity documents.'],
  ['Backups', 'You can download a passphrase-protected backup or delete this browser’s budget in Settings. Existing downloaded copies remain on your device. A forgotten passphrase cannot be reset. Anyone using an unlocked session can see its contents.'],
];
const deviceTerms = [
  ['Using BudgetBrain', 'Use only records you are authorised to manage. Check imported amounts, dates and estimates before making decisions. The app does not make payments or move money.'],
  ['Estimates', 'The coach can misunderstand a question. Your estimates depend on the information you enter. This tool cannot verify that a pay deposit or bill has cleared.'],
  ['Local storage', 'Clearing site data, private browsing and device storage limits can remove a budget. Keep an encrypted backup and the passphrase used to create it.'],
];

export default function Legal() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const local = import.meta.env.VITE_BROWSER_APP === 'true';
  const isPrivacy = pathname === '/privacy';
  return (
    <main className="legal-page">
      <article className="legal-card">
        <Link className="back-link" to={user ? (local ? '/settings#ai' : '/settings#privacy') : '/login'}>{user ? 'Back to settings' : 'Back to sign in'}</Link>
        <p className="eyebrow">BudgetBrain</p>
        <h1>{isPrivacy ? 'Privacy notice' : 'Terms of use'}</h1>
        <p className="legal-warning">BudgetBrain is a budgeting aid. Verify your financial records before relying on an estimate.</p>
        {(local ? (isPrivacy ? devicePrivacy : deviceTerms) : (isPrivacy ? privacy : terms)).map(([title, text]) => (
          <section key={title}><h2>{title}</h2><p>{text}</p></section>
        ))}
        <Link className="text-link" to={isPrivacy ? '/terms' : '/privacy'}>{isPrivacy ? 'Terms of use' : 'Privacy notice'}</Link>
      </article>
    </main>
  );
}
