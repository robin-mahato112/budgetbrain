import LinkedBank from '../components/dashboard/LinkedBank';
import DemoBankPanel from '../components/dashboard/DemoBankPanel';
import PageContainer from '../components/layout/PageContainer';

export default function DemoBank() {
  return (
    <PageContainer
      eyebrow="Account balances"
      title={import.meta.env.VITE_BROWSER_APP === 'true' ? 'Balances & imports' : 'Connect Bank'}
      description={import.meta.env.VITE_BROWSER_APP === 'true'
        ? 'Use manual balances and CSV imports in a private budget, or explore fictional accounts in the sample budget.'
        : 'Choose one bank account or explore a fictional scenario. You can also use manual setup without connecting a bank.'}
    >
      <LinkedBank />
      <DemoBankPanel />
    </PageContainer>
  );
}
