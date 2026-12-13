import LinkedBank from '../components/dashboard/LinkedBank';
import DemoBankPanel from '../components/dashboard/DemoBankPanel';
import PageContainer from '../components/layout/PageContainer';

export default function DemoBank() {
  return (
    <PageContainer
      eyebrow="Account balances"
      title="Connect Bank"
      description="Choose one bank account or explore a fictional scenario. You can also use manual setup without connecting a bank."
    >
      <LinkedBank />
      <DemoBankPanel />
    </PageContainer>
  );
}
