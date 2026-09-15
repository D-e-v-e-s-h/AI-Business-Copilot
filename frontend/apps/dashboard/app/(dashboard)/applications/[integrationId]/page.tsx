import { ApplicationDetail } from "../../../../features/applications/application-detail";

/**
 * In Next 16 route params are async, so the page awaits them and hands the id
 * down to the client component that fetches with it.
 */
const ApplicationDetailPage = async ({ params }: { params: Promise<{ integrationId: string }> }) => {
  const { integrationId } = await params;

  return <ApplicationDetail integrationId={integrationId} />;
};

export default ApplicationDetailPage;
