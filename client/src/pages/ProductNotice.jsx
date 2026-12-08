import { Link } from 'react-router-dom';

export default function ProductNotice({ kind }) {
  const privacy = kind === 'privacy';
  return <main className="page-container" style={{ maxWidth: '48rem', margin: '2rem auto', padding: '1.5rem' }}>
    <h1>{privacy ? 'Privacy notice' : 'Prototype terms'}</h1>
    <p>BudgetBrain is a portfolio prototype. Do not use it to store sensitive financial or identity documents.</p>
    {privacy ? <>
      <h2>What the application stores</h2>
      <p>Your account email, name, password hash, entered plan and confirmed transaction records are stored on the server. The browser stores a login token and display preferences. Fictional demo imports are labelled; no live bank connection exists.</p>
      <h2>Optional AI</h2>
      <p>Smart Add reads sentences on the BudgetBrain server by default. Selecting AI extraction sends the entered sentence to Groq. “Explain this” shows your saved calculation. If you select “Share these totals with Groq”, BudgetBrain sends your plan currency, balance, total bills due, safety buffer and calculated spending amount for that request. Provider retention depends on the operator's account.</p>
      <p>Text documents are parsed on the server. Images and PDFs open a form for manual entry. Unconfirmed previews expire after 30 minutes. Confirmed entries appear in your history, and confirmed unpaid bills appear in Protected Essentials.</p>
      <h2>Your records</h2>
      <p>Signed-in users can export their records or delete their account in Settings. Hosting logs and backups may have separate retention. The operator must supply contact details and a deployment-specific retention policy before inviting real users.</p>
    </> : <>
      <h2>An estimate, not a guarantee</h2>
      <p>The spending estimate depends on the balance, dates and bills you enter. It may omit expenses you have not recorded. It is not financial advice, a bank balance or a promise that a purchase is affordable.</p>
      <h2>Demo use</h2>
      <p>Use fictional data while evaluating the prototype. Check the calculation breakdown and update the manual balance after spending. Expected income is not counted as money available today.</p>
    </>}
    <p><Link to="/">Return to BudgetBrain</Link></p>
  </main>;
}
