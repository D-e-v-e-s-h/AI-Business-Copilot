import { redirect } from "next/navigation";

/**
 * The canvas defines no route at `/` - the dashboard's sections all live under
 * the `(dashboard)` group - so the root sends the user to the first of them
 * rather than inventing a landing page.
 */
const RootPage = () => {
  redirect("/dashboard");
};

export default RootPage;
