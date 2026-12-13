import PageContainer from '../components/layout/PageContainer';
import SmartEntryPanel from '../components/dashboard/SmartEntryPanel';

export default function SmartAdd() {
  return <PageContainer eyebrow="Transactions" title="Smart Add" description="Enter an expense, a payslip or a bill. Review the details before saving.">
    <SmartEntryPanel/>
  </PageContainer>;
}
