// Sales & Finance dashboards for a company with data sources on. Its figures are read from the
// company's own spreadsheets and QuickBooks, never typed in by hand. First comes the dashboard the
// company's admins build for themselves from those connected sources (ReportDashboard). Under it
// sit the views: cards for the outside pages the company keeps beside it, each opening over the
// hub (ViewCards), when the company keeps links. A source an admin set up for this section still
// shows its state and read-only values below; with none set up, nothing stands in for it.
import { Link } from "react-router-dom";
import ViewCards from "../../components/links/ViewCards.tsx";
import ReportDashboard from "../../components/reports/ReportDashboard.tsx";
import SourcePanel from "../../components/sync/SourcePanel.tsx";
import PageHeader from "../../components/ui/PageHeader.tsx";
import Tabs from "../../components/ui/Tabs.tsx";
import { secondaryClass } from "../../components/ui/type.ts";
import { useHub } from "../../context/HubContext.tsx";
import { hasModule } from "../../lib/modules.ts";
import { SALES_FINANCE_TABS } from "./salesFinanceTabs.ts";

export default function SalesFinancePage() {
  const { company } = useHub();

  return (
    <>
      <PageHeader eyebrow={company!.name} title="Sales & Finance" description="Figures read from the company's own sources, and the pages kept beside them. Nothing here is typed in by hand." />
      <Tabs items={SALES_FINANCE_TABS} />
      <div className="space-y-6">
        <ReportDashboard companyId={company!.id} />
        {hasModule(company!, "external_links") ? <ViewCards companyId={company!.id} navGroup="sales_finance" canManage /> : null}
        <SourcePanel companyId={company!.id} companyTimeZone={company!.time_zone} targetModule="sales_reporting" scaffold={null} />
        <SourcePanel companyId={company!.id} companyTimeZone={company!.time_zone} targetModule="financial_reporting" scaffold={null} />
      </div>
      <p className={`mt-4 ${secondaryClass}`}>
        {company!.manual_financials ? (
          <>
            The manual <Link to="/financials" className="text-link hover:underline">Financials</Link> and{" "}
            <Link to="/marketing" className="text-link hover:underline">Marketing</Link> pages sit in this section too.
          </>
        ) : (
          <>
            The <Link to="/marketing" className="text-link hover:underline">Marketing</Link> page sits in this section too.
          </>
        )}
      </p>
    </>
  );
}
