import { ReportsWorkspace } from "../../../features/reports/reports-workspace";

/**
 * Reports — the generated PDFs and the report settings that schedule them.
 *
 * A thin Server Component: the section needs state (filters, page, the selected
 * application, the open form) so the client boundary starts one level down, in
 * the feature, rather than here.
 */
const ReportsPage = () => <ReportsWorkspace />;

export default ReportsPage;
